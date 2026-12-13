import { escapeHtml, decodeEntities } from "./escapeHtml";
import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { acceptMediaUrl } from "./mediaUrl";
import { syndicationToken } from "./x";

const X_MEDIA_HOSTS = ["twimg.com"];
const TWEET_ID = /^[0-9]{1,20}$/;
const TRAILING_SHORT_LINKS = /(?:\s*https:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/;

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

const bestMp4Url = (variants: unknown) => {
  if (!Array.isArray(variants)) return undefined;
  const best = (variants as Variant[])
    .filter((v) => v?.content_type === "video/mp4" && acceptMediaUrl(v.url, X_MEDIA_HOSTS))
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
  return best ? acceptMediaUrl(best.url, X_MEDIA_HOSTS) : undefined;
};

const sizeMeta = (media: MediaDetail) => {
  const width = Number(media.original_info?.width) || 1280;
  const height = Number(media.original_info?.height) || 720;
  return { original: { width, height, size: `${width}x${height}`, aspect: width / height } };
};

const attachment = (media: MediaDetail, index: number, tweetId: string) => {
  const preview = acceptMediaUrl(media.media_url_https, X_MEDIA_HOSTS);
  const base = { id: `${tweetId}${index}`, remote_url: null, preview_remote_url: null, text_url: null, description: null, meta: sizeMeta(media) };
  if (media.type === "video" || media.type === "animated_gif") {
    const url = bestMp4Url(media.video_info?.variants);
    if (!url) return undefined;
    return { ...base, type: media.type === "animated_gif" ? "gifv" : "video", url, preview_url: preview ?? null };
  }
  return preview ? { ...base, type: "image", url: preview, preview_url: preview } : undefined;
};

const contentHtml = (text: string) =>
  `<p>${escapeHtml(decodeEntities(text).replace(TRAILING_SHORT_LINKS, "")).replace(/\n/g, "<br>")}</p>`;

export const parseTweetStatus = (json: string, tweetId: string) => {
  try {
    const tweet = JSON.parse(json);
    const user = tweet?.user;
    if (tweet?.__typename !== "Tweet" || typeof user?.screen_name !== "string" || typeof tweet.text !== "string") return undefined;
    const url = `https://x.com/${user.screen_name}/status/${tweetId}`;
    const details: MediaDetail[] = Array.isArray(tweet.mediaDetails) ? tweet.mediaDetails : [];
    const avatar = acceptMediaUrl(user.profile_image_url_https, X_MEDIA_HOSTS);
    const createdAt = new Date(tweet.created_at);
    return {
      id: tweetId,
      url,
      uri: url,
      created_at: Number.isNaN(createdAt.getTime()) ? new Date(0).toISOString() : createdAt.toISOString(),
      edited_at: null,
      reblog: null,
      in_reply_to_id: null,
      in_reply_to_account_id: null,
      language: typeof tweet.lang === "string" ? tweet.lang : null,
      content: contentHtml(tweet.text),
      spoiler_text: "",
      visibility: "public",
      media_attachments: details.map((m, i) => attachment(m, i, tweetId)).filter((a) => a !== undefined),
      account: {
        id: typeof user.id_str === "string" ? user.id_str : user.screen_name,
        display_name: typeof user.name === "string" && user.name ? user.name : user.screen_name,
        username: user.screen_name,
        acct: user.screen_name,
        url: `https://x.com/${user.screen_name}`,
        uri: `https://x.com/${user.screen_name}`,
        avatar: avatar ?? null,
        avatar_static: avatar ?? null,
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
    };
  } catch (_) {
    return undefined;
  }
};

export const fetchXStatus = async (tweetId: string, options: LimitedFetchOptions) => {
  if (!TWEET_ID.test(tweetId)) return undefined;
  const json = await fetchLimitedText(
    `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=${syndicationToken(tweetId)}`,
    options
  );
  return json ? parseTweetStatus(json, tweetId) : undefined;
};

export const activityLink = (host: string, tweetId: string) =>
  `<link href="https://${escapeHtml(host)}/users/x/statuses/${escapeHtml(tweetId)}" rel="alternate" type="application/activity+json">`;
