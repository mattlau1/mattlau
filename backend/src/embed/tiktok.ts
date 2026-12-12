import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { acceptMediaUrl } from "./mediaUrl";
import { EmbedData } from "./types";
import { decodeEntities, truncate } from "./escapeHtml";

const TIKTOK_MEDIA_HOSTS = ["tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "tiktokv.com", "tiktokv.us", "ibyteimg.com", "byteimg.com"];
const HANDLE = /^[A-Za-z0-9._]{1,64}$/;
const VIDEO_ID = /^[0-9]{1,25}$/;
const META_TAG = /<meta\s+([^>]*?)\/?>/gi;
const ATTRIBUTE = /([a-z:_-]+)="([^"]*)"/gi;
const DESCRIPTION_CHARS = 280;
const AUTHOR_SEPARATOR = " · ";
const CRAWLER_USER_AGENT = "facebookexternalhit/1.1";
const GENERIC_TEXTS = new Set([
  "visit tiktok to discover videos!",
  "watch, follow, and discover more trending content.",
  "tiktok - make your day",
]);

const readMetaTags = (html: string) => {
  const tags = new Map<string, string>();
  for (const [, attributes] of html.matchAll(META_TAG)) {
    const parsed = new Map<string, string>();
    for (const [, name, value] of attributes.matchAll(ATTRIBUTE)) parsed.set(name.toLowerCase(), value);
    const key = parsed.get("property") ?? parsed.get("name");
    const content = parsed.get("content");
    if (key && content !== undefined && !tags.has(key)) tags.set(key, decodeEntities(content));
  }
  return tags;
};

const specificText = (value: string | undefined) =>
  value && !GENERIC_TEXTS.has(value.trim().toLowerCase()) ? value.trim() : undefined;

export const parseTikTokHtml = (html: string, videoId: string, handle?: string): EmbedData | undefined => {
  const tags = readMetaTags(html);
  const title = specificText(tags.get("og:title"));
  if (!title) return undefined;
  const pageUrl = tags.get("og:url");
  if (pageUrl && !pageUrl.includes(`/video/${videoId}`)) return undefined;
  const separator = title.lastIndexOf(AUTHOR_SEPARATOR);
  const caption = separator > 0 ? title.slice(0, separator) : title;
  const nickname = separator > 0 ? title.slice(separator + AUTHOR_SEPARATOR.length).trim() : "";
  const author = nickname || handle;
  return {
    platform: "tiktok",
    title: author && handle ? `${author} (@${handle})` : author || title,
    description: truncate(specificText(tags.get("og:description")) ?? caption, DESCRIPTION_CHARS),
    image: acceptMediaUrl(tags.get("og:image"), TIKTOK_MEDIA_HOSTS),
  };
};

export const fetchTikTok = async (handle: string, videoId: string, options: LimitedFetchOptions) => {
  if (!HANDLE.test(handle) || !VIDEO_ID.test(videoId)) return undefined;
  const html = await fetchLimitedText(`https://www.tiktok.com/@${handle}/video/${videoId}`, {
    ...options,
    headers: { ...options.headers, "User-Agent": CRAWLER_USER_AGENT },
  });
  return html ? parseTikTokHtml(html, videoId, handle) : undefined;
};
