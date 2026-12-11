import { Router } from "express";
import { getFullURL, recordClick } from "../shortUrls";
import { asyncHandler } from "../asyncHandler";
import { toEmbedFriendlyURL } from "../embedHosts";

const router = Router();

const SITE_URL = process.env.SITE_URL || "https://www.mattlau.dev";

const CRAWLER_UA =
  /discordbot|twitterbot|facebookexternalhit|facebot|slackbot|telegrambot|whatsapp|linkedinbot|embedly|skypeuripreview|redditbot|applebot|googlebot|bingbot/i;

export const isValidCode = (code: string) => /^[A-Za-z0-9_-]{1,64}$/.test(code);

export const isCrawler = (userAgent: string | undefined) => !!userAgent && CRAWLER_UA.test(userAgent);

router.get(
  "/r/:code",
  asyncHandler(async (req, res) => {
    const shortenedURL = req.params.code;
    res.set("Cache-Control", "no-store");
    if (!isValidCode(shortenedURL)) {
      res.redirect(302, SITE_URL);
      return;
    }

    if (isCrawler(req.get("user-agent"))) {
      const fullURL = await getFullURL(shortenedURL);
      res.redirect(302, fullURL ? toEmbedFriendlyURL(fullURL) : SITE_URL);
      return;
    }

    const fullURL = await recordClick(shortenedURL);
    res.redirect(302, fullURL || SITE_URL);
  })
);

export default router;
