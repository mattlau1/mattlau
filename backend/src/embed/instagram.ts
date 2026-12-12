import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { acceptDimension, acceptMediaUrl } from "./mediaUrl";
import { EmbedData } from "./types";
import { truncate } from "./escapeHtml";

const INSTAGRAM_MEDIA_HOSTS = ["fbcdn.net", "cdninstagram.com"];
const CONTEXT_JSON = /"contextJSON":("(?:[^"\\]|\\.)*")/;
const SHORTCODE = /^[A-Za-z0-9_-]{5,30}$/;
const DESCRIPTION_CHARS = 280;

export const parseInstagramEmbedHtml = (html: string): EmbedData | undefined => {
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
    return {
      platform: "instagram",
      title: `@${username}`,
      description: truncate(typeof caption === "string" ? caption : "", DESCRIPTION_CHARS),
      image,
      video: videoUrl
        ? {
            url: videoUrl,
            width: acceptDimension(media.dimensions?.width, 720),
            height: acceptDimension(media.dimensions?.height, 1280),
          }
        : undefined,
    };
  } catch (_) {
    return undefined;
  }
};

export const fetchInstagram = async (shortcode: string, options: LimitedFetchOptions) => {
  if (!SHORTCODE.test(shortcode)) return undefined;
  const html = await fetchLimitedText(`https://www.instagram.com/p/${shortcode}/embed/captioned/`, {
    ...options,
    headers: { ...options.headers, "User-Agent": "facebookexternalhit/1.1" },
  });
  return html ? parseInstagramEmbedHtml(html) : undefined;
};
