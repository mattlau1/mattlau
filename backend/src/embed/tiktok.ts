import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { acceptMediaUrl } from "./mediaUrl";
import { EmbedData } from "./types";
import { truncate } from "./escapeHtml";

const TIKTOK_MEDIA_HOSTS = ["tiktokcdn.com", "tiktokcdn-us.com", "tiktokv.com", "tiktokv.us", "ibyteimg.com", "byteimg.com"];
const HANDLE = /^[A-Za-z0-9._]{1,64}$/;
const VIDEO_ID = /^[0-9]{1,25}$/;
const REHYDRATION_JSON = /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/;
const DESCRIPTION_CHARS = 280;
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const parseTikTokHtml = (html: string, videoId: string): EmbedData | undefined => {
  const match = REHYDRATION_JSON.exec(html);
  if (!match) return undefined;
  try {
    const data = JSON.parse(match[1]);
    const item = data?.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
    const uniqueId = item?.author?.uniqueId;
    if (!item || (item.id && item.id !== videoId) || typeof uniqueId !== "string" || !uniqueId) {
      return undefined;
    }
    const image = acceptMediaUrl(item.video?.originCover ?? item.video?.cover, TIKTOK_MEDIA_HOSTS);
    if (!image) return undefined;
    const nickname = typeof item.author.nickname === "string" && item.author.nickname ? item.author.nickname : uniqueId;
    return {
      platform: "tiktok",
      title: `${nickname} (@${uniqueId})`,
      description: truncate(typeof item.desc === "string" ? item.desc : "", DESCRIPTION_CHARS),
      image,
    };
  } catch (_) {
    return undefined;
  }
};

export const fetchTikTok = async (handle: string, videoId: string, options: LimitedFetchOptions) => {
  if (!HANDLE.test(handle) || !VIDEO_ID.test(videoId)) return undefined;
  const html = await fetchLimitedText(`https://www.tiktok.com/@${handle}/video/${videoId}`, {
    ...options,
    headers: { ...options.headers, "User-Agent": BROWSER_USER_AGENT },
  });
  return html ? parseTikTokHtml(html, videoId) : undefined;
};
