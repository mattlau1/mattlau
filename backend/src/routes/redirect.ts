import { Router } from "express";
import { recordClick } from "../shortUrls";
import { asyncHandler } from "../asyncHandler";
import { resolveCrawlerResponse } from "../embed/resolveCrawler";
import { liveEmbedDeps } from "../embed/liveDeps";
import { CrawlerResponse, EmbedDeps } from "../embed/types";

const SITE_URL = process.env.SITE_URL || "https://www.mattlau.dev";

const CRAWLER_UA =
  /discordbot|twitterbot|facebookexternalhit|facebot|slackbot|telegrambot|whatsapp|linkedinbot|embedly|skypeuripreview|redditbot|applebot|googlebot|bingbot/i;

export const isValidCode = (code: string) => /^[A-Za-z0-9_-]{1,64}$/.test(code);

export const isDiscordbot = (userAgent: string | undefined) => !!userAgent && /discordbot/i.test(userAgent);

const discordRedirectTarget = (response: Extract<CrawlerResponse, { kind: "html" }>) => {
  if (response.playerPage) return undefined;
  if (response.platform === "instagram") return response.mediaUrl;
  return response.mediaUrl ?? response.fullURL;
};

export const isCrawler = (userAgent: string | undefined) => !!userAgent && CRAWLER_UA.test(userAgent);

export const createRedirectRouter = (embedDeps: EmbedDeps) => {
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

      const fullURL = await recordClick(shortenedURL);
      res.redirect(302, fullURL || SITE_URL);
    })
  );

  return router;
};

export default createRedirectRouter(liveEmbedDeps);
