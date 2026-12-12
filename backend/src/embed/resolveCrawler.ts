import { fetchInstagram } from "./instagram";
import { LimitedFetchOptions } from "./fetchLimited";
import { parsePost } from "./parsePost";
import { renderEmbedPage } from "./renderPage";
import { fetchTikTok } from "./tiktok";
import { CrawlerResponse, EmbedData, EmbedDeps, PostRef, StoredEmbed } from "./types";
import { fetchX } from "./x";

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
  }
};

const respond = (embed: StoredEmbed | undefined, fullURL: string): CrawlerResponse =>
  embed ? { kind: "html", html: renderEmbedPage(embed, fullURL) } : { kind: "redirect", url: fullURL };

export const resolveCrawlerResponse = async (code: string, deps: EmbedDeps): Promise<CrawlerResponse> => {
  const link = await deps.loadLink(code).catch(() => undefined);
  if (!link) return { kind: "redirect", url: undefined };

  const post = parsePost(link.fullURL);
  if (!post) return { kind: "redirect", url: link.fullURL };

  const nowSeconds = Math.floor(deps.nowMs() / 1000);
  if (link.embed !== undefined && (link.embedExpiresAt ?? 0) > nowSeconds) {
    return respond(link.embed, link.fullURL);
  }

  try {
    if (!(await deps.consumeFetchBudget(deps.nowMs()))) return respond(undefined, link.fullURL);

    const embed =
      (await fetchEmbed(post, {
        fetch: deps.fetch,
        timeoutMs: deps.timeoutMs,
        headers: { Accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
      }).catch(() => undefined)) ?? null;
    const ttl = embed ? EMBED_TTL_SECONDS : FAILED_EMBED_TTL_SECONDS;
    await deps.saveEmbed(code, embed, nowSeconds + ttl);
    return respond(embed, link.fullURL);
  } catch (_) {
    return respond(undefined, link.fullURL);
  }
};
