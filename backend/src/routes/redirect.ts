import { Router } from "express";
import ShortUrl from "../models/ShortUrl";
import { asyncHandler } from "../asyncHandler";

const router = Router();

const SITE_URL = process.env.SITE_URL || "https://www.mattlau.dev";

// Link-preview crawlers (Discord, Slack, iMessage, ...). They follow the 302 and
// build the embed from the destination page, so they get the same redirect as
// people; they are just not counted as clicks.
const CRAWLER_UA =
  /discordbot|twitterbot|facebookexternalhit|facebot|slackbot|telegrambot|whatsapp|linkedinbot|embedly|skypeuripreview|redditbot|applebot|googlebot|bingbot/i;

// Generated codes are lowercase words; allow a little more for hand-made ones.
// Anything else is rejected without touching the database.
export const isValidCode = (code: string) => /^[A-Za-z0-9_-]{1,64}$/.test(code);

export const isCrawler = (userAgent: string | undefined) => !!userAgent && CRAWLER_UA.test(userAgent);

// Resolves a short code with a server-side 302. Because there's no HTML/JS in the
// way, Discord and other unfurlers follow the redirect and embed the destination
// (images, videos, YouTube, etc.) natively.
router.get(
  "/r/:code",
  asyncHandler(async (req, res) => {
    const shortenedURL = req.params.code;
    res.set("Cache-Control", "no-store");
    if (!isValidCode(shortenedURL)) {
      res.redirect(302, SITE_URL);
      return;
    }

    // one DB round trip: look up and count the click together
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
