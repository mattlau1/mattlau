import { fetchInstagram } from "./instagram";
import { LimitedFetchOptions } from "./fetchLimited";
import { parsePost } from "./parsePost";
import { renderEmbedPage, renderYouTubePage } from "./renderPage";
import { fetchTikTok } from "./tiktok";
import { acceptSignedMediaUrl, acceptVideoDimensions } from "./signedMediaUrl";
import { CrawlerResponse, EmbedData, EmbedDeps, LinkRecord, PostRef, StoredEmbed } from "./types";
import { fetchX } from "./x";
import { fetchYouTube } from "./youtube";

export const EMBED_TTL_SECONDS = 6 * 60 * 60;
export const FAILED_EMBED_TTL_SECONDS = 10 * 60;

const fetchEmbed = (post: PostRef, options: LimitedFetchOptions): Promise<EmbedData | undefined> => {
  switch (post.platform) {
    case "instagram":
      return fetchInstagram(post.id, options);
    case "x":
      return fetchX(post.id, options);
    case "tiktok":
      return fetchTikTok(post.handle ?? "", post.id, options);
    case "youtube":
      return fetchYouTube(post.id, options);
  }
};

const FALLBACK_VIDEO_WIDTH = 720;
const FALLBACK_VIDEO_HEIGHT = 1280;

const withStoredMedia = (embed: StoredEmbed | undefined, link: LinkRecord, post: PostRef, nowSeconds: number): StoredEmbed | undefined => {
  if (!embed || post.platform !== "instagram") return embed;
  const image = !embed.image && link.imageUrl !== undefined ? acceptSignedMediaUrl(link.imageUrl, nowSeconds) : undefined;
  const video = !embed.video && link.videoUrl !== undefined ? acceptSignedMediaUrl(link.videoUrl, nowSeconds) : undefined;
  if (!image?.ok && !video?.ok) return embed;
  const merged: EmbedData = { ...embed };
  if (image?.ok) merged.image = image.media.url;
  if (video?.ok) {
    const size = acceptVideoDimensions(link.videoWidth, link.videoHeight) ?? { width: FALLBACK_VIDEO_WIDTH, height: FALLBACK_VIDEO_HEIGHT };
    merged.video = { url: video.media.url, ...size };
  }
  return merged;
};

const respond = (embed: StoredEmbed | undefined, fullURL: string, post: PostRef): CrawlerResponse => {
  if (!embed) return { kind: "redirect", url: fullURL };
  if (post.platform === "youtube") {
    return { kind: "html", html: renderYouTubePage(embed.title, post.id), fullURL, playerPage: true, platform: post.platform };
  }
  return { kind: "html", html: renderEmbedPage(embed, fullURL), fullURL, mediaUrl: embed.video?.url, playerPage: false, platform: post.platform };
};

export const resolveCrawlerResponse = async (code: string, deps: EmbedDeps, options: { youtube?: boolean } = {}): Promise<CrawlerResponse> => {
  const link = await deps.loadLink(code).catch(() => undefined);
  if (!link) return { kind: "redirect", url: undefined };

  const post = parsePost(link.fullURL);
  if (!post || (post.platform === "youtube" && !options.youtube)) return { kind: "redirect", url: link.fullURL };

  const nowSeconds = Math.floor(deps.nowMs() / 1000);
  if (link.embed !== undefined && (link.embedExpiresAt ?? 0) > nowSeconds) {
    return respond(withStoredMedia(link.embed, link, post, nowSeconds), link.fullURL, post);
  }

  try {
    if (!(await deps.consumeFetchBudget(deps.nowMs()))) return respond(undefined, link.fullURL, post);

    const embed =
      (await fetchEmbed(post, {
        fetch: deps.fetch,
        timeoutMs: deps.timeoutMs,
        headers: { Accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
      }).catch(() => undefined)) ?? null;
    const ttl = embed ? EMBED_TTL_SECONDS : FAILED_EMBED_TTL_SECONDS;
    await deps.saveEmbed(code, embed, nowSeconds + ttl).catch((e) => console.error("saveEmbed failed", e?.name));
    return respond(withStoredMedia(embed, link, post, nowSeconds), link.fullURL, post);
  } catch (_) {
    return respond(undefined, link.fullURL, post);
  }
};
