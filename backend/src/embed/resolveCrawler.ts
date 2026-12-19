import { fetchInstagram } from "./instagram";
import { LimitedFetchOptions } from "./fetchLimited";
import { parsePost } from "./parsePost";
import { renderEmbedPage, renderYouTubePage } from "./renderPage";
import { fetchTikTok } from "./tiktok";
import { acceptSignedMediaUrl, acceptXMediaUrl, acceptVideoDimensions } from "./signedMediaUrl";
import { CrawlerResponse, EmbedData, EmbedDeps, LinkRecord, PostRef, StoredEmbed } from "./types";
import { firstObservation, isAwaitingBinding, isAwaitingMedia, LIVE_WAIT_TIMING, mustWait, realSleep, WaitClock, waitWhile } from "../pendingLink";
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

export const BOT_MEDIA_ONLY_TITLE = "Instagram";

export const withStoredMedia = (embed: StoredEmbed | undefined, link: LinkRecord, post: PostRef, nowSeconds: number): StoredEmbed | undefined => {
  if (post.platform !== "instagram" && post.platform !== "x") return embed;
  const base: EmbedData = embed ?? { platform: post.platform, title: post.platform === "x" ? link.xTitle ?? "X" : BOT_MEDIA_ONLY_TITLE, description: post.platform === "x" ? link.xDescription ?? "" : "" };
  const accept = post.platform === "x" ? acceptXMediaUrl : (value: unknown, _kind: "video" | "image", now: number) => acceptSignedMediaUrl(value, now);
  const image = !base.image && link.imageUrl !== undefined ? accept(link.imageUrl, "image", nowSeconds) : undefined;
  const video = !base.video && link.videoUrl !== undefined ? accept(link.videoUrl, "video", nowSeconds) : undefined;
  if (!image?.ok && !video?.ok) return embed;
  const merged: EmbedData = { ...base };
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

const markPending = (response: CrawlerResponse, pending: boolean): CrawlerResponse =>
  pending ? { ...response, pending: true } : response;

type FreshEmbed = { fetched: false } | { fetched: true; embed: StoredEmbed };

const fetchFresh = async (post: PostRef, deps: EmbedDeps, budgetEndMs: number): Promise<FreshEmbed> => {
  try {
    if (!(await deps.consumeFetchBudget(deps.nowMs()))) return { fetched: false };
    const timeoutMs = Math.min(deps.timeoutMs, budgetEndMs - deps.nowMs());
    if (timeoutMs <= 0) return { fetched: false };
    const embed =
      (await fetchEmbed(post, {
        fetch: deps.fetch,
        timeoutMs,
        headers: { Accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
      }).catch(() => undefined)) ?? null;
    return { fetched: true, embed };
  } catch (_) {
    return { fetched: false };
  }
};

const mayWait = async (deps: EmbedDeps, nowMs: number) => {
  if (!deps.consumeWaitBudget) return true;
  return deps.consumeWaitBudget(nowMs).catch(() => false);
};

export const resolveCrawlerResponse = async (code: string, deps: EmbedDeps, options: { youtube?: boolean } = {}): Promise<CrawlerResponse> => {
  const timing = deps.waitTiming ?? LIVE_WAIT_TIMING;
  const clock: WaitClock = { nowMs: () => deps.nowMs(), sleep: deps.sleep ?? realSleep };
  const startMs = deps.nowMs();
  const load = deps.loadLink.bind(deps);
  const first = await firstObservation(load, code);
  const deadlineMs = mustWait(first, startMs) && (await mayWait(deps, startMs)) ? startMs + Math.min(timing.capMs, timing.responseBudgetMs) : startMs;

  const binding = await waitWhile(first, load, code, (row, now) => isAwaitingBinding(row, now), deadlineMs, clock, timing.pollMs);
  const link = binding.row;
  if (!link || link.fullURL === undefined) {
    return markPending({ kind: "redirect", url: undefined }, binding.stillWaiting);
  }
  const fullURL = link.fullURL;

  const post = parsePost(fullURL);
  if (!post || (post.platform === "youtube" && !options.youtube)) return { kind: "redirect", url: fullURL };

  const cached = link.embed !== undefined && (link.embedExpiresAt ?? 0) > Math.floor(deps.nowMs() / 1000);
  const fresh = cached ? undefined : fetchFresh(post, deps, startMs + timing.responseBudgetMs);

  const media = await waitWhile({ row: link, throttled: false }, load, code, (row, now) => isAwaitingMedia(row, now), deadlineMs, clock, timing.pollMs);
  const latest = media.row?.fullURL === fullURL ? media.row : link;
  const finalLink: LinkRecord = { ...latest, fullURL };
  const nowSeconds = Math.floor(deps.nowMs() / 1000);
  const pending = isAwaitingMedia(latest, deps.nowMs());

  if (!fresh) return markPending(respond(withStoredMedia(finalLink.embed, finalLink, post, nowSeconds), fullURL, post), pending);

  const outcome = await fresh;
  if (!outcome.fetched) return markPending(respond(withStoredMedia(undefined, finalLink, post, nowSeconds), fullURL, post), pending);
  if (!pending) {
    const ttl = outcome.embed ? EMBED_TTL_SECONDS : FAILED_EMBED_TTL_SECONDS;
    await deps.saveEmbed(code, outcome.embed, nowSeconds + ttl).catch((e) => console.error("saveEmbed failed", e?.name));
  }
  return markPending(respond(withStoredMedia(outcome.embed, finalLink, post, nowSeconds), fullURL, post), pending);
};

export const resolveVisitorTarget = async (
  code: string,
  deps: EmbedDeps,
  recordClick: (code: string) => Promise<string | undefined>
): Promise<string | undefined> => {
  const timing = deps.waitTiming ?? LIVE_WAIT_TIMING;
  const clock: WaitClock = { nowMs: () => deps.nowMs(), sleep: deps.sleep ?? realSleep };
  const startMs = deps.nowMs();
  const load = deps.loadLink.bind(deps);
  const first = await firstObservation(load, code);
  if (!(first.throttled || isAwaitingBinding(first.row, startMs)) || !(await mayWait(deps, startMs))) return undefined;
  const binding = await waitWhile(first, load, code, (row, now) => isAwaitingBinding(row, now), startMs + Math.min(timing.capMs, timing.responseBudgetMs), clock, timing.pollMs);
  return binding.row?.fullURL === undefined ? undefined : recordClick(code);
};
