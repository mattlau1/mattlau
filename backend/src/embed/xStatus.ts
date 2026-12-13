import { escapeHtml, decodeEntities } from "./escapeHtml";
import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { acceptMediaUrl } from "./mediaUrl";
import { syndicationToken } from "./x";
import { EmbedData } from "./types";

const X_MEDIA_HOSTS = ["twimg.com"];
const TWEET_ID = /^[0-9]{1,20}$/;
const TRAILING_SHORT_LINKS = /(?:\s*https:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/;
const AUTHOR_TITLE = /^(.*) \(@([A-Za-z0-9_]{1,15})\)$/;
const URL_HANDLE = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\//i;
const NOT_HANDLES = new Set(["i", "intent", "home", "search"]);
const UNKNOWN_AUTHOR_NAME = "x.com";
const SNOWFLAKE_EPOCH_MS = BigInt("1288834974657");
const FIRST_SNOWFLAKE_ID = BigInt("29700859247");
const FALLBACK_WIDTH = 1280;
const FALLBACK_HEIGHT = 720;

interface Variant {
  content_type?: unknown;
  bitrate?: unknown;
  url?: unknown;
}

interface MediaDetail {
  type?: unknown;
  media_url_https?: unknown;
  original_info?: { width?: unknown; height?: unknown };
  video_info?: { variants?: unknown };
}

interface TweetUser {
  screen_name: string;
  name?: unknown;
  id_str?: unknown;
  profile_image_url_https?: unknown;
}

interface Tweet {
  __typename?: "Tweet";
  text: string;
  user: TweetUser;
  id_str?: unknown;
  lang?: unknown;
  created_at?: unknown;
  mediaDetails?: unknown;
  quoted_tweet?: unknown;
}

interface Author {
  username: string;
  displayName: string;
  id: string;
  avatar: string | null;
  profileUrl?: string;
}

interface Attachment {
  id: string;
  type: "image" | "video" | "gifv";
  url: string;
  preview_url: string | null;
  remote_url: null;
  preview_remote_url: null;
  text_url: null;
  description: null;
  meta: { original: { width: number; height: number; size: string; aspect: number } };
}

const asTweet = (value: unknown): Tweet | undefined => {
  const candidate = (value as { __typename?: unknown })?.__typename === "TweetWithVisibilityResults" ? (value as { tweet?: unknown }).tweet : value;
  const tweet = candidate as Partial<Tweet> | undefined;
  const typename = (tweet as { __typename?: unknown } | undefined)?.__typename;
  if ((typename !== undefined && typename !== "Tweet") || typeof tweet?.text !== "string" || typeof tweet.user?.screen_name !== "string") return undefined;
  return tweet as Tweet;
};

const bestMp4Url = (variants: unknown) => {
  if (!Array.isArray(variants)) return undefined;
  const best = (variants as Variant[])
    .filter((v) => v?.content_type === "video/mp4" && acceptMediaUrl(v.url, X_MEDIA_HOSTS))
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
  return best ? acceptMediaUrl(best.url, X_MEDIA_HOSTS) : undefined;
};

const sizeMeta = (width: number, height: number) => ({ original: { width, height, size: `${width}x${height}`, aspect: width / height } });

const makeAttachment = (id: string, type: Attachment["type"], url: string, preview: string | undefined, width: number, height: number): Attachment => ({
  id,
  type,
  url,
  preview_url: preview ?? null,
  remote_url: null,
  preview_remote_url: null,
  text_url: null,
  description: null,
  meta: sizeMeta(width, height),
});

const tweetAttachment = (media: MediaDetail, id: string): Attachment | undefined => {
  const preview = acceptMediaUrl(media.media_url_https, X_MEDIA_HOSTS);
  const width = Number(media.original_info?.width) || FALLBACK_WIDTH;
  const height = Number(media.original_info?.height) || FALLBACK_HEIGHT;
  if (media.type === "video" || media.type === "animated_gif") {
    const url = bestMp4Url(media.video_info?.variants);
    return url ? makeAttachment(id, media.type === "animated_gif" ? "gifv" : "video", url, preview, width, height) : undefined;
  }
  return preview ? makeAttachment(id, "image", preview, preview, width, height) : undefined;
};

const tweetAttachments = (tweet: Tweet, idPrefix: string) => {
  const details: MediaDetail[] = Array.isArray(tweet.mediaDetails) ? tweet.mediaDetails : [];
  return details.map((m, i) => tweetAttachment(m, `${idPrefix}${i}`)).filter((a): a is Attachment => a !== undefined);
};

const tweetAuthor = (user: TweetUser): Author => ({
  username: user.screen_name,
  displayName: typeof user.name === "string" && user.name ? user.name : user.screen_name,
  id: typeof user.id_str === "string" ? user.id_str : user.screen_name,
  avatar: acceptMediaUrl(user.profile_image_url_https, X_MEDIA_HOSTS) ?? null,
});

const cleanText = (text: string) => decodeEntities(text).replace(TRAILING_SHORT_LINKS, "");

const htmlLines = (text: string) => escapeHtml(text).replace(/\n/g, "<br>");

const quoteHtml = (quoted: Tweet) => {
  const author = tweetAuthor(quoted.user);
  return `<p>Quoting ${escapeHtml(`${author.displayName} (@${author.username})`)}:<br>${htmlLines(cleanText(quoted.text))}</p>`;
};

export const snowflakeTimeMs = (tweetId: string): number | undefined => {
  if (!TWEET_ID.test(tweetId)) return undefined;
  const id = BigInt(tweetId);
  return id >= FIRST_SNOWFLAKE_ID ? Number((id >> BigInt(22)) + SNOWFLAKE_EPOCH_MS) : undefined;
};

const validIso = (value: unknown) => {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || date.getTime() <= 0 ? undefined : date.toISOString();
};

const createdAt = (stated: unknown, tweetId: string, fallbackMs: number) =>
  validIso(stated) ?? validIso(snowflakeTimeMs(tweetId)) ?? new Date(fallbackMs).toISOString();

const handleFromUrl = (url: string) => {
  const handle = URL_HANDLE.exec(url)?.[1];
  return handle && !NOT_HANDLES.has(handle.toLowerCase()) ? handle : undefined;
};

const embedAuthor = (title: string, fullURL: string): Author => {
  const match = AUTHOR_TITLE.exec(title);
  if (match) return { username: match[2], displayName: match[1] || match[2], id: match[2], avatar: null };
  const handle = handleFromUrl(fullURL);
  const displayName = title.trim() || (handle ? `@${handle}` : "X");
  if (handle) return { username: handle, displayName, id: handle, avatar: null };
  return { username: UNKNOWN_AUTHOR_NAME, displayName, id: UNKNOWN_AUTHOR_NAME, avatar: null, profileUrl: fullURL };
};

const buildStatus = (id: string, url: string, author: Author, content: string, media: Attachment[], createdAt: string, language: string | null) => ({
  id,
  url,
  uri: url,
  created_at: createdAt,
  edited_at: null,
  reblog: null,
  in_reply_to_id: null,
  in_reply_to_account_id: null,
  language,
  content,
  spoiler_text: "",
  sensitive: false,
  visibility: "public",
  media_attachments: media,
  account: {
    id: author.id,
    display_name: author.displayName,
    username: author.username,
    acct: author.username,
    url: author.profileUrl ?? `https://x.com/${author.username}`,
    uri: author.profileUrl ?? `https://x.com/${author.username}`,
    avatar: author.avatar,
    avatar_static: author.avatar,
    locked: false,
    bot: false,
    group: false,
    emojis: [],
    fields: [],
  },
  mentions: [],
  tags: [],
  emojis: [],
  card: null,
  poll: null,
});

export type XStatus = ReturnType<typeof buildStatus>;

export const parseTweetStatus = (json: string, statusId: string, fallbackMs: number): XStatus | undefined => {
  try {
    const tweet = asTweet(JSON.parse(json));
    if (!tweet) return undefined;
    const author = tweetAuthor(tweet.user);
    const tweetId = typeof tweet.id_str === "string" ? tweet.id_str : statusId;
    const quoted = asTweet(tweet.quoted_tweet);
    const own = tweetAttachments(tweet, statusId);
    const media = own.length || !quoted ? own : tweetAttachments(quoted, `${statusId}q`);
    const content = `<p>${htmlLines(cleanText(tweet.text))}</p>${quoted ? quoteHtml(quoted) : ""}`;
    const language = typeof tweet.lang === "string" ? tweet.lang : null;
    return buildStatus(statusId, `https://x.com/${author.username}/status/${tweetId}`, author, content, media, createdAt(tweet.created_at, tweetId, fallbackMs), language);
  } catch (_) {
    return undefined;
  }
};

export const statusFromEmbed = (statusId: string, embed: EmbedData, fullURL: string, tweetId: string, fallbackMs: number): XStatus => {
  const author = embedAuthor(embed.title, fullURL);
  const media = embed.video
    ? [makeAttachment(`${statusId}0`, "video", embed.video.url, embed.image, embed.video.width, embed.video.height)]
    : embed.image
      ? [makeAttachment(`${statusId}0`, "image", embed.image, embed.image, FALLBACK_WIDTH, FALLBACK_HEIGHT)]
      : [];
  return buildStatus(statusId, fullURL, author, `<p>${htmlLines(embed.description)}</p>`, media, createdAt(undefined, tweetId, fallbackMs), null);
};

export const fetchXStatus = async (statusId: string, tweetId: string, fallbackMs: number, options: LimitedFetchOptions) => {
  if (!TWEET_ID.test(tweetId)) return undefined;
  const json = await fetchLimitedText(
    `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=${syndicationToken(tweetId)}`,
    options
  );
  return json ? parseTweetStatus(json, statusId, fallbackMs) : undefined;
};

export const activityLink = (host: string, statusId: string) =>
  `<link href="https://${escapeHtml(host)}/users/x/statuses/${escapeHtml(statusId)}" rel="alternate" type="application/activity+json">`;
