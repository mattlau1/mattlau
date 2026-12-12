import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { acceptDimension, acceptMediaUrl } from "./mediaUrl";
import { EmbedData } from "./types";
import { decodeEntities, truncate } from "./escapeHtml";

const X_MEDIA_HOSTS = ["twimg.com"];
const TWEET_ID = /^[0-9]{1,20}$/;
const TRAILING_SHORT_LINKS = /(?:\s*https:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/;
const VARIANT_SIZE = /\/(\d{2,5})x(\d{2,5})\//;
const DESCRIPTION_CHARS = 280;

interface Variant {
  content_type?: unknown;
  bitrate?: unknown;
  url?: unknown;
}

const bestMp4 = (variants: unknown) => {
  if (!Array.isArray(variants)) return undefined;
  const mp4s = (variants as Variant[])
    .filter((v) => v?.content_type === "video/mp4" && acceptMediaUrl(v.url, X_MEDIA_HOSTS))
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  return mp4s[0];
};

export const parseTweetJson = (json: string): EmbedData | undefined => {
  try {
    const tweet = JSON.parse(json);
    const screenName = tweet?.user?.screen_name;
    if (tweet?.__typename !== "Tweet" || typeof screenName !== "string" || typeof tweet.text !== "string") {
      return undefined;
    }
    const displayName = typeof tweet.user.name === "string" && tweet.user.name ? tweet.user.name : screenName;

    const media = Array.isArray(tweet.mediaDetails) ? tweet.mediaDetails[0] : undefined;
    const variant = bestMp4(media?.video_info?.variants);
    const videoUrl = variant ? acceptMediaUrl(variant.url, X_MEDIA_HOSTS) : undefined;
    const photo = Array.isArray(tweet.photos) ? tweet.photos[0] : undefined;
    const image = acceptMediaUrl(media?.media_url_https ?? photo?.url, X_MEDIA_HOSTS);
    if (!videoUrl && !image) {
      return {
        platform: "x",
        title: `${displayName} (@${screenName})`,
        description: truncate(decodeEntities(tweet.text), DESCRIPTION_CHARS),
      };
    }

    const size = videoUrl ? VARIANT_SIZE.exec(videoUrl) : null;
    const text = decodeEntities(tweet.text).replace(TRAILING_SHORT_LINKS, "");
    return {
      platform: "x",
      title: `${displayName} (@${screenName})`,
      description: truncate(text, DESCRIPTION_CHARS),
      image,
      video: videoUrl
        ? {
            url: videoUrl,
            width: acceptDimension(size ? Number(size[1]) : media?.original_info?.width, 1280),
            height: acceptDimension(size ? Number(size[2]) : media?.original_info?.height, 720),
          }
        : undefined,
    };
  } catch (_) {
    return undefined;
  }
};

export const syndicationToken = (tweetId: string) =>
  ((Number(tweetId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");

export const fetchX = async (tweetId: string, options: LimitedFetchOptions) => {
  if (!TWEET_ID.test(tweetId)) return undefined;
  const json = await fetchLimitedText(
    `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=${syndicationToken(tweetId)}`,
    options
  );
  return json ? parseTweetJson(json) : undefined;
};
