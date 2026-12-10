import { Router } from "express";
import ShortUrl from "../models/ShortUrl";
import { isValidURL } from "../isValidURL";
import { asyncHandler } from "../asyncHandler";

const router = Router();
const MAX_CODE_ATTEMPTS = 5;

const isDuplicateKey = (e: any, field: string) =>
  e?.code === 11000 && (e.keyPattern?.[field] || e.keyValue?.[field] !== undefined);

// shortens the given link and returns the short code
// if the link was already shortened, return the existing code
router.post(
  "/shorten",
  asyncHandler(async (req, res) => {
    const fullURL = req.body?.fullURL;
    if (typeof fullURL !== "string" || !isValidURL(fullURL)) {
      res.sendStatus(400);
      return;
    }

    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      const existing = await ShortUrl.findOne({ fullURL }, { shortenedURL: 1 }).lean();
      if (existing) {
        res.send({ url: existing.shortenedURL });
        return;
      }

      try {
        const entry = await ShortUrl.create({ fullURL });
        res.send({ url: entry.shortenedURL });
        return;
      } catch (e) {
        // random code collided, or the same URL was created concurrently: try again
        if (isDuplicateKey(e, "shortenedURL") || isDuplicateKey(e, "fullURL")) continue;
        throw e;
      }
    }
    res.sendStatus(503);
  })
);

// gets the amount of clicks for a given short code
router.get(
  "/clicks/:shortURL",
  asyncHandler(async (req, res) => {
    const url = await ShortUrl.findOne({ shortenedURL: req.params.shortURL }, { clicks: 1 }).lean();
    if (url === null) {
      res.sendStatus(404);
      return;
    }
    res.send({ clicks: url.clicks });
  })
);

export default router;
