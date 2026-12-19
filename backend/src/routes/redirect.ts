import { Request, Response, Router } from "express";
import { recordClick } from "../shortUrls";
import { isValidCode } from "../code";
import { asyncHandler } from "../asyncHandler";
import { resolveCrawlerResponse, resolveVisitorTarget, withStoredMedia } from "../embed/resolveCrawler";
import { liveEmbedDeps } from "../embed/liveDeps";
import { CrawlerResponse, EmbedDeps } from "../embed/types";
import { parsePost } from "../embed/parsePost";
import { activityLink, fetchXStatus, statusFromEmbed, XStatus } from "../embed/xStatus";

const SITE_URL = process.env.SITE_URL || "https://www.mattlau.dev";
const PUBLIC_HOST = new URL(SITE_URL).host;
const STATUS_CACHE_SECONDS = 600;
const FALLBACK_CACHE_SECONDS = 60;
const FAILED_STATUS_CACHE_SECONDS = 300;
const STATUS_CACHE_ENTRIES = 100;

const CRAWLER_UA =
  /discordbot|twitterbot|facebookexternalhit|facebot|slackbot|telegrambot|whatsapp|linkedinbot|embedly|skypeuripreview|redditbot|applebot|googlebot|bingbot/i;

export { isValidCode };

export const isDiscordbot = (userAgent: string | undefined) => !!userAgent && /discordbot/i.test(userAgent);

const discordRedirectTarget = (response: Extract<CrawlerResponse, { kind: "html" }>) => {
  if (response.playerPage || response.platform === "instagram" || response.platform === "x") return undefined;
  return response.mediaUrl ?? response.fullURL;
};

export const isCrawler = (userAgent: string | undefined) => !!userAgent && CRAWLER_UA.test(userAgent);

export interface ClickDeps {
  recordClick(code: string): Promise<string | undefined>;
}

export const createRedirectRouter = (embedDeps: EmbedDeps, clicks: ClickDeps = { recordClick }) => {
  const router = Router();

  router.get(
    "/r/:code",
    asyncHandler(async (req, res) => {
      const shortenedURL = req.params.code;
      res.set("Cache-Control", "no-store");
      if (!isValidCode(shortenedURL)) {
        res.redirect(302, SITE_URL);
        return;
      }

      const userAgent = req.get("user-agent");
      if (isCrawler(userAgent)) {
        const crawlerResponse = await resolveCrawlerResponse(shortenedURL, embedDeps, { youtube: isDiscordbot(userAgent) });
        if (crawlerResponse.pending) console.warn("crawler served before link finished", crawlerResponse.kind);
        if (crawlerResponse.kind === "html") {
          const discordRedirect = isDiscordbot(userAgent) ? discordRedirectTarget(crawlerResponse) : undefined;
          if (discordRedirect) {
            res.redirect(302, discordRedirect);
            return;
          }
          const xCard = crawlerResponse.platform === "x" && isDiscordbot(userAgent);
          const html = xCard ? crawlerResponse.html.replace("</head>", `${activityLink(PUBLIC_HOST, shortenedURL)}\n</head>`) : crawlerResponse.html;
          res.status(200).type("html").send(html);
          return;
        }
        res.redirect(302, crawlerResponse.url || SITE_URL);
        return;
      }

      const fullURL =
        (await clicks.recordClick(shortenedURL)) ?? (await resolveVisitorTarget(shortenedURL, embedDeps, clicks.recordClick));
      res.redirect(302, fullURL || SITE_URL);
    })
  );

  const statusCache = new Map<string, { status: XStatus | undefined; expiresAtMs: number }>();
  const inFlight = new Map<string, Promise<XStatus | undefined>>();

  const remember = (key: string, status: XStatus | undefined, nowMs: number) => {
    statusCache.delete(key);
    if (statusCache.size >= STATUS_CACHE_ENTRIES) statusCache.delete(statusCache.keys().next().value as string);
    const ttlSeconds = status ? STATUS_CACHE_SECONDS : FAILED_STATUS_CACHE_SECONDS;
    statusCache.set(key, { status, expiresAtMs: nowMs + ttlSeconds * 1000 });
  };

  const sendJson = (res: Response, status: XStatus, maxAgeSeconds: number) => {
    res.set("Cache-Control", `public, max-age=${maxAgeSeconds}`);
    res.status(200).json(status);
  };

  const notFound = (res: Response) => {
    res.set("Cache-Control", `public, max-age=${FALLBACK_CACHE_SECONDS}`);
    res.sendStatus(404);
  };

  const fetchUnderStatusBudget = async (key: string, code: string, tweetId: string, nowMs: number) => {
    if (!(await embedDeps.consumeStatusBudget(nowMs))) return undefined;
    const status = await fetchXStatus(code, tweetId, nowMs, {
      fetch: embedDeps.fetch,
      timeoutMs: embedDeps.timeoutMs,
      headers: { Accept: "application/json" },
    }).catch(() => undefined);
    remember(key, status, nowMs);
    return status;
  };

  const freshStatus = (code: string, tweetId: string, nowMs: number) => {
    const key = `${code}:${tweetId}`;
    const cached = statusCache.get(key);
    if (cached && cached.expiresAtMs > nowMs) return Promise.resolve(cached.status);
    const pending = inFlight.get(key);
    if (pending) return pending;
    const started = fetchUnderStatusBudget(key, code, tweetId, nowMs).finally(() => inFlight.delete(key));
    inFlight.set(key, started);
    return started;
  };

  const xStatusRoute = async (req: Request, res: Response) => {
    const code = String(req.params.code);
    try {
      const link = isValidCode(code) ? await embedDeps.loadLink(code, { consistent: false }) : undefined;
      const post = link?.fullURL ? parsePost(link.fullURL) : undefined;
      if (!link?.fullURL || post?.platform !== "x") {
        notFound(res);
        return;
      }
      const nowMs = embedDeps.nowMs();
      const fallback = withStoredMedia(link.embed, { ...link, fullURL: link.fullURL }, post, Math.floor(nowMs / 1000));
      if (link.embed === null && !fallback) {
        notFound(res);
        return;
      }
      const status = await freshStatus(code, post.id, nowMs).catch(() => undefined);
      if (status && (!fallback?.video || status.media_attachments.some((media) => media.type === "video" || media.type === "gifv"))) {
        sendJson(res, status, STATUS_CACHE_SECONDS);
        return;
      }
      if (fallback) {
        sendJson(res, statusFromEmbed(code, fallback, link.fullURL, post.id, nowMs), FALLBACK_CACHE_SECONDS);
        return;
      }
      notFound(res);
    } catch (_) {
      if (!res.headersSent) notFound(res);
    }
  };

  router.get(["/api/v1/statuses/:code", "/v1/statuses/:code"], xStatusRoute);

  return router;
};

export default createRedirectRouter(liveEmbedDeps);
