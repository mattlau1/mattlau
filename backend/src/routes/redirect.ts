import { Router } from "express";
import ShortUrl from "../models/ShortUrl";
import { asyncHandler } from "../asyncHandler";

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

    const doc = isCrawler(req.get("user-agent"))
      ? await ShortUrl.findOne({ shortenedURL }, { fullURL: 1 }).lean()
      : await ShortUrl.findOneAndUpdate(
          { shortenedURL },
          { $inc: { clicks: 1 } },
          { projection: { fullURL: 1 }, lean: true }
        );

    res.redirect(302, doc ? doc.fullURL : SITE_URL);
  })
);

export default router;
