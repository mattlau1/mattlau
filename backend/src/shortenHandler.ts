import { Request, Response } from "express";
import { CanonicalResult } from "./canonicalUrl";

export interface ShortenDeps {
  canonicalise: (input: string) => Promise<CanonicalResult>;
  findCodeByFullURL: (fullURL: string) => Promise<string | undefined>;
  createShortUrl: (code: string, fullURL: string) => Promise<boolean>;
  generateCode: () => string;
  maxCodeAttempts?: number;
}

export const REJECTION_MESSAGES = {
  "share-unresolved":
    "That Instagram share link could not be resolved. Open the post and paste its link (instagram.com/p/..., /reel/... or /tv/...) instead.",
  "instagram-mirror": "Instagram mirror links are not supported. Paste the instagram.com post link instead.",
  "invalid-post": "That X or Instagram link is not a post link. Paste a link to a single post instead.",
} as const;

export const shortenHandler = (deps: ShortenDeps) => async (req: Request, res: Response) => {
  const canonical = await deps.canonicalise(req.body.fullURL);
  if (!canonical.ok) {
    res.status(400).send({ error: REJECTION_MESSAGES[canonical.reason] });
    return;
  }

  const fullURL = canonical.url;
  for (let attempt = 0; attempt < (deps.maxCodeAttempts ?? 5); attempt++) {
    const existing = await deps.findCodeByFullURL(fullURL);
    if (existing) {
      res.send({ url: existing });
      return;
    }

    const code = deps.generateCode();
    if (await deps.createShortUrl(code, fullURL)) {
      res.send({ url: code });
      return;
    }
  }
  res.sendStatus(503);
};
