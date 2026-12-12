import { escapeHtml } from "./escapeHtml";
import { EmbedData, Platform } from "./types";

const SITE_NAMES: Record<Platform, string> = { instagram: "Instagram", x: "X", tiktok: "TikTok" };
const THEME_COLORS: Record<Platform, string> = { instagram: "#E1306C", x: "#1D9BF0", tiktok: "#FE2C55" };

type Tag = readonly [attribute: "property" | "name", key: string, value: string | number];

const renderTag = ([attribute, key, value]: Tag) =>
  `<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(String(value))}">`;

export const buildTags = (embed: EmbedData, canonicalUrl: string): Tag[] => {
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

export const renderEmbedPage = (embed: EmbedData, canonicalUrl: string) =>
  [
    "<!DOCTYPE html>",
    '<html><head><meta charset="utf-8">',
    `<title>${escapeHtml(embed.title)}</title>`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}">`,
    `<meta http-equiv="refresh" content="0;url=${escapeHtml(canonicalUrl)}">`,
    ...buildTags(embed, canonicalUrl).map(renderTag),
    "</head><body></body></html>",
  ].join("\n");
