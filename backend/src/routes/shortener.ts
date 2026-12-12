import { Router } from "express";
import { createShortUrl, findCodeByFullURL, generateCode, getClicks, saveMediaUrl } from "../shortUrls";
import { isValidURL } from "../isValidURL";
import { isValidCode } from "./redirect";
import { asyncHandler } from "../asyncHandler";
import { rateLimit } from "../rateLimit";
import { botShortenLimits, selectShortenLimit } from "../botShorten";
import { canonicaliseUrl } from "../canonicalUrl";
import { shortenHandler } from "../shortenHandler";

const envInt = (name: string, fallback: number) => {
  const n = parseInt(process.env[name] || "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const shortenLimit = rateLimit(
  { name: "shorten", perIp: true, max: envInt("SHORTEN_LIMIT_PER_IP_HOURLY", 20), windowSeconds: 3600 },
  { name: "shorten", perIp: false, max: envInt("SHORTEN_LIMIT_GLOBAL_DAILY", 200), windowSeconds: 86400 }
);

const botShortenLimit = rateLimit(
  ...botShortenLimits(envInt("BOT_SHORTEN_LIMIT_HOURLY", 60), envInt("BOT_SHORTEN_LIMIT_DAILY", 300))
);

const shortenGate = selectShortenLimit(process.env.BOT_SHORTEN_TOKEN, botShortenLimit, shortenLimit);

const router = Router();

router.post(
  "/shorten",
  (req, res, next) => (isValidURL(req.body?.fullURL, req.hostname) ? next() : res.sendStatus(400)),
  shortenGate,
  asyncHandler(
    shortenHandler({ canonicalise: canonicaliseUrl, findCodeByFullURL, createShortUrl, saveMediaUrl, generateCode })
  )
);

router.get(
  "/clicks/:shortURL",
  asyncHandler(async (req, res) => {
    if (!isValidCode(req.params.shortURL)) {
      res.sendStatus(404);
      return;
    }
    const clicks = await getClicks(req.params.shortURL);
    if (clicks === undefined) {
      res.sendStatus(404);
      return;
    }
    res.send({ clicks });
  })
);

export default router;
