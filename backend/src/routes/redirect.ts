import { Router } from "express";
import { recordClick } from "../shortUrls";
import { isValidCode } from "../code";
import { asyncHandler } from "../asyncHandler";
import { resolveCrawlerResponse, resolveVisitorTarget } from "../embed/resolveCrawler";
import { liveEmbedDeps } from "../embed/liveDeps";
import { CrawlerResponse, EmbedDeps } from "../embed/types";
import { parsePost } from "../embed/parsePost";
import { activityLink, fetchXStatus } from "../embed/xStatus";

const SITE_URL = process.env.SITE_URL || "https://www.mattlau.dev";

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
          const xPost = crawlerResponse.platform === "x" && isDiscordbot(userAgent) ? parsePost(crawlerResponse.fullURL) : undefined;
          const html = xPost ? crawlerResponse.html.replace("</head>", `${activityLink(req.get("host") ?? "", xPost.id)}\n</head>`) : crawlerResponse.html;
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

  router.get(
    "/api/v1/statuses/:id",
    asyncHandler(async (req, res) => {
      res.set("Cache-Control", "no-store");
      if (!(await embedDeps.consumeFetchBudget(embedDeps.nowMs()))) {
        res.sendStatus(503);
        return;
      }
      const status = await fetchXStatus(req.params.id, {
        fetch: embedDeps.fetch,
        timeoutMs: embedDeps.timeoutMs,
        headers: { Accept: "application/json" },
      }).catch(() => undefined);
      if (!status) {
        res.sendStatus(404);
        return;
      }
      res.status(200).json(status);
    })
  );

  return router;
};

export default createRedirectRouter(liveEmbedDeps);
