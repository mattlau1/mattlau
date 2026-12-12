import { escapeHtml } from "./escapeHtml";
import { EmbedData, Platform } from "./types";
import { youtubeWatchUrl } from "./youtube";

const SITE_NAMES: Record<Platform, string> = { instagram: "Instagram", x: "X", tiktok: "TikTok", youtube: "YouTube" };
const THEME_COLORS: Record<Platform, string> = { instagram: "#E1306C", x: "#1D9BF0", tiktok: "#FE2C55", youtube: "#FF0000" };

type Tag = readonly [attribute: "property" | "name", key: string, value: string | number];

const renderTag = ([attribute, key, value]: Tag) =>
  `<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(String(value))}">`;

const isPureVideo = (embed: EmbedData) => embed.platform === "instagram" && embed.video !== undefined && Boolean(embed.image);

const buildPureVideoTags = (embed: EmbedData & { video: NonNullable<EmbedData["video"]> }): Tag[] => {
  const { url, width, height } = embed.video;
  const tags: Tag[] = [
    ["property", "og:type", "video.other"],
    ["name", "twitter:card", "player"],
    ["property", "og:video", url],
    ["property", "og:video:url", url],
    ["property", "og:video:secure_url", url],
    ["property", "og:video:type", "video/mp4"],
    ["property", "og:video:width", width],
    ["property", "og:video:height", height],
    ["name", "twitter:player:stream", url],
    ["name", "twitter:player:stream:content_type", "video/mp4"],
  ];
  if (embed.image) tags.push(["property", "og:image", embed.image]);
  return tags;
};

export const buildTags = (embed: EmbedData, canonicalUrl: string): Tag[] => {
  if (isPureVideo(embed) && embed.video) return buildPureVideoTags({ ...embed, video: embed.video });
  const tags: Tag[] = [
    ["property", "og:site_name", SITE_NAMES[embed.platform]],
    ["property", "og:title", embed.title],
    ["property", "og:url", canonicalUrl],
    ["name", "theme-color", THEME_COLORS[embed.platform]],
  ];
  if (embed.description) tags.push(["property", "og:description", embed.description]);

  if (embed.video) {
    const { url, width, height } = embed.video;
    tags.push(
      ["name", "twitter:card", "player"],
      ["property", "og:type", "video.other"],
      ["property", "og:video", url],
      ["property", "og:video:secure_url", url],
      ["property", "og:video:type", "video/mp4"],
      ["property", "og:video:width", width],
      ["property", "og:video:height", height],
      ["name", "twitter:player:stream", url],
      ["name", "twitter:player:stream:content_type", "video/mp4"],
      ["name", "twitter:player:width", width],
      ["name", "twitter:player:height", height]
    );
    if (embed.image) {
      tags.push(["property", "og:image", embed.image], ["name", "twitter:image", embed.image]);
    }
  } else if (embed.image) {
    tags.push(
      ["name", "twitter:card", "summary_large_image"],
      ["property", "og:image", embed.image],
      ["name", "twitter:image", embed.image]
    );
  } else {
    tags.push(["name", "twitter:card", "summary"]);
  }
  return tags;
};

export const buildYouTubeTags = (title: string, id: string): Tag[] => {
  const player = `https://www.youtube.com/embed/${id}`;
  const tags: Tag[] = [["property", "og:site_name", "YouTube"], ["property", "og:url", youtubeWatchUrl(id)]];
  if (title) tags.push(["property", "og:title", title]);
  tags.push(
    ["property", "og:image", `https://i.ytimg.com/vi/${id}/hqdefault.jpg`],
    ["property", "og:type", "video.other"],
    ["property", "og:video:url", player],
    ["property", "og:video:secure_url", player],
    ["property", "og:video:type", "text/html"],
    ["property", "og:video:width", 1280],
    ["property", "og:video:height", 720],
    ["name", "twitter:card", "player"],
    ["name", "twitter:player", player],
    ["name", "twitter:player:width", 1280],
    ["name", "twitter:player:height", 720]
  );
  return tags;
};

export const renderYouTubePage = (title: string, id: string) =>
  [
    "<!DOCTYPE html>",
    '<html><head><meta charset="utf-8">',
    `<title>${escapeHtml(title || "YouTube")}</title>`,
    `<link rel="canonical" href="${escapeHtml(youtubeWatchUrl(id))}">`,
    `<meta http-equiv="refresh" content="0;url=${escapeHtml(youtubeWatchUrl(id))}">`,
    ...buildYouTubeTags(title, id).map(renderTag),
    "</head><body></body></html>",
  ].join("\n");

export const renderEmbedPage = (embed: EmbedData, canonicalUrl: string) =>
  [
    "<!DOCTYPE html>",
    '<html><head><meta charset="utf-8">',
    `<title>${isPureVideo(embed) ? "" : escapeHtml(embed.title)}</title>`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}">`,
    `<meta http-equiv="refresh" content="0;url=${escapeHtml(canonicalUrl)}">`,
    ...buildTags(embed, canonicalUrl).map(renderTag),
    "</head><body></body></html>",
  ].join("\n");
