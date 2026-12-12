import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { acceptDimension, acceptMediaUrl } from "./mediaUrl";
import { EmbedData } from "./types";
import { decodeEntities, truncate } from "./escapeHtml";

const INSTAGRAM_MEDIA_HOSTS = ["fbcdn.net", "cdninstagram.com"];
const CONTEXT_JSON = /"contextJSON":("(?:[^"\\]|\\.)*")/;
const SHORTCODE = /^[A-Za-z0-9_-]{5,30}$/;
const DESCRIPTION_CHARS = 280;
const RENDERED_IMAGE = /<img class="EmbeddedMediaImage"[^<>]*?\ssrc="([^"<>]+)"/;
const RENDERED_USERNAME = /<a class="CaptionUsername"[^<>]*>([A-Za-z0-9._]{1,30})<\/a>|class="UsernameText">([A-Za-z0-9._]{1,30})</;
const CAPTION_START = '<div class="Caption">';
const CAPTION_END = '<div class="CaptionComments"';
export const MAX_CAPTION_MARKUP_CHARS = 64 * 1024;
const CAPTION_USERNAME_LINK = /^\s*<a class="CaptionUsername"[^<>]*>[^<>]*<\/a>/;
const LINE_BREAK = /<br\s*\/?>/gi;
const TAG = /<[^<>]*>/g;

const captionMarkup = (html: string) => {
  const start = html.indexOf(CAPTION_START);
  if (start < 0) return undefined;
  const from = start + CAPTION_START.length;
  const region = html.slice(from, from + MAX_CAPTION_MARKUP_CHARS);
  const end = region.indexOf(CAPTION_END);
  return end < 0 ? undefined : region.slice(0, end);
};

const renderedCaption = (html: string) => {
  const caption = captionMarkup(html);
  if (!caption) return "";
  const text = caption.replace(CAPTION_USERNAME_LINK, "").replace(LINE_BREAK, "\n").replace(TAG, "");
  return decodeEntities(text).replace(/\n{3,}/g, "\n\n");
};

const parseRenderedEmbedHtml = (html: string): EmbedData | undefined => {
  const src = RENDERED_IMAGE.exec(html)?.[1];
  const image = src ? acceptMediaUrl(decodeEntities(src), INSTAGRAM_MEDIA_HOSTS) : undefined;
  const usernameMatch = RENDERED_USERNAME.exec(html);
  const username = usernameMatch?.[1] ?? usernameMatch?.[2];
  if (!image || !username) return undefined;
  return {
    platform: "instagram",
    title: `@${username}`,
    description: truncate(renderedCaption(html), DESCRIPTION_CHARS),
    image,
  };
};

const parseContextJson = (html: string): EmbedData | undefined => {
  const match = CONTEXT_JSON.exec(html);
  if (!match) return undefined;
  try {
    const context = JSON.parse(JSON.parse(match[1]));
    const media = context?.gql_data?.shortcode_media;
    const username = media?.owner?.username;
    if (!media || typeof username !== "string" || !username) return undefined;

    const image = acceptMediaUrl(media.display_url, INSTAGRAM_MEDIA_HOSTS);
    const videoUrl = media.is_video ? acceptMediaUrl(media.video_url, INSTAGRAM_MEDIA_HOSTS) : undefined;
    if (!image && !videoUrl) return undefined;

    const caption = media.edge_media_to_caption?.edges?.[0]?.node?.text;
    const embed: EmbedData = {
      platform: "instagram",
      title: `@${username}`,
      description: truncate(typeof caption === "string" ? caption : "", DESCRIPTION_CHARS),
    };
    if (image) embed.image = image;
    if (videoUrl) {
      embed.video = {
        url: videoUrl,
        width: acceptDimension(media.dimensions?.width, 720),
        height: acceptDimension(media.dimensions?.height, 1280),
      };
    }
    return embed;
  } catch (_) {
    return undefined;
  }
};

export const parseInstagramEmbedHtml = (html: string): EmbedData | undefined =>
  parseContextJson(html) ?? parseRenderedEmbedHtml(html);

export const fetchInstagram = async (shortcode: string, options: LimitedFetchOptions) => {
  if (!SHORTCODE.test(shortcode)) return undefined;
  const html = await fetchLimitedText(`https://www.instagram.com/p/${shortcode}/embed/captioned/`, {
    ...options,
    headers: { ...options.headers, "User-Agent": "facebookexternalhit/1.1" },
  });
  return html ? parseInstagramEmbedHtml(html) : undefined;
};
