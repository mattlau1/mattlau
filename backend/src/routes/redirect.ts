import { Router } from "express";
import { recordClick } from "../shortUrls";
import { isValidCode } from "../code";
import { asyncHandler } from "../asyncHandler";
import { resolveCrawlerResponse, resolveVisitorTarget } from "../embed/resolveCrawler";
import { liveEmbedDeps } from "../embed/liveDeps";
import { CrawlerResponse, EmbedDeps } from "../embed/types";

const SITE_URL = process.env.SITE_URL || "https://www.mattlau.dev";

const CRAWLER_UA =
  /discordbot|twitterbot|facebookexternalhit|facebot|slackbot|telegrambot|whatsapp|linkedinbot|embedly|skypeuripreview|redditbot|applebot|googlebot|bingbot/i;

export { isValidCode };

export const isDiscordbot = (userAgent: string | undefined) => !!userAgent && /discordbot/i.test(userAgent);

const discordRedirectTarget = (response: Extract<CrawlerResponse, { kind: "html" }>) => {
  if (response.playerPage || response.platform === "instagram") return undefined;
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
          res.status(200).type("html").send(crawlerResponse.html);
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

  return router;
};

export default createRedirectRouter(liveEmbedDeps);
