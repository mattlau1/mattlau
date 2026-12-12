import { fetchLimitedText, LimitedFetchOptions } from "./fetchLimited";
import { truncate } from "./escapeHtml";
import { EmbedData } from "./types";

const TITLE_CHARS = 200;

export const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export const parseOembedTitle = (json: string) => {
  try {
    const title = JSON.parse(json)?.title;
    return typeof title === "string" ? truncate(title, TITLE_CHARS) : "";
  } catch (_) {
    return "";
  }
};

export const fetchYouTube = async (id: string, options: LimitedFetchOptions): Promise<EmbedData> => {
  const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeWatchUrl(id))}&format=json`;
  const body = await fetchLimitedText(oembed, options).catch(() => undefined);
  return { platform: "youtube", title: body ? parseOembedTitle(body) : "", description: "" };
};
