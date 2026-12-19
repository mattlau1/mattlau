import { Request, Response } from "express";
import { CanonicalResult } from "./canonicalUrl";
import { parsePost } from "./embed/parsePost";
import { acceptSignedMediaUrl, acceptXMediaUrl, acceptVideoDimensions, AcceptedMediaUrl, MediaKind, RequestedMedia } from "./embed/signedMediaUrl";
import { isValidCode } from "./code";
import { bindReservedCode, BindStore } from "./reservations";

export interface ShortenDeps {
  canonicalise: (input: string) => Promise<CanonicalResult>;
  findCodeByFullURL: (fullURL: string) => Promise<string | undefined>;
  createShortUrl: (code: string, fullURL: string, media?: RequestedMedia) => Promise<boolean>;
  saveMediaUrl?: (code: string, kind: MediaKind, media: AcceptedMediaUrl) => Promise<boolean>;
  generateCode: () => string;
  bindStore?: BindStore;
  nowMs?: () => number;
  nowSeconds?: () => number;
  maxCodeAttempts?: number;
}

export const REJECTION_MESSAGES = {
  "share-unresolved":
    "That Instagram share link could not be resolved. Open the post and paste its link (instagram.com/p/..., /reel/... or /tv/...) instead.",
  "instagram-mirror": "Instagram mirror links are not supported. Paste the instagram.com post link instead.",
  "invalid-post": "That X or Instagram link is not a post link. Paste a link to a single post instead.",
} as const;

export const BIND_REFUSED_MESSAGE = "That code is not an open reservation and is not already bound to this link.";

type ReservedCodeRequest = { kind: "none" } | { kind: "invalid" } | { kind: "bind"; code: string; mediaPending: boolean };

const reservedCodeRequest = (req: Request, res: Response): ReservedCodeRequest => {
  const { code, mediaPending } = req.body;
  if (code === undefined && mediaPending === undefined) return { kind: "none" };
  if (res.locals.botAuthenticated !== true) {
    console.warn("reserved code ignored", "not-bot");
    return { kind: "none" };
  }
  if (code === undefined) {
    console.warn("media pending ignored", "no-code");
    return { kind: "none" };
  }
  if (typeof code !== "string" || !isValidCode(code)) return { kind: "invalid" };
  if (mediaPending !== undefined && typeof mediaPending !== "boolean") return { kind: "invalid" };
  return { kind: "bind", code, mediaPending: mediaPending === true };
};

const MEDIA_FIELDS = [
  ["video", "videoUrl"],
  ["image", "imageUrl"],
] as const;

const requestedMedia = (req: Request, res: Response, fullURL: string, deps: ShortenDeps): RequestedMedia => {
  const media: RequestedMedia = {};
  if (res.locals.botAuthenticated !== true) return media;
  const given = MEDIA_FIELDS.filter(([, field]) => req.body[field] !== undefined);
  if (given.length === 0) return media;
  const platform = parsePost(fullURL)?.platform;
  if (platform !== "instagram" && platform !== "x") {
    for (const [, field] of given) console.warn("media url ignored", field, "not-instagram");
    return media;
  }
  const now = deps.nowSeconds?.() ?? Math.floor(Date.now() / 1000);
  for (const [kind, field] of given) {
    const result = platform === "x" ? acceptXMediaUrl(req.body[field], kind, now) : acceptSignedMediaUrl(req.body[field], now);
    if (result.ok) {
      media[kind] = result.media;
      if (kind === "video") {
        Object.assign(result.media, acceptVideoDimensions(req.body.videoWidth, req.body.videoHeight));
        if (platform === "x") {
          if (typeof req.body.xTitle === "string" && req.body.xTitle.length <= 120) result.media.xTitle = req.body.xTitle;
          if (typeof req.body.xDescription === "string" && req.body.xDescription.length <= 280) result.media.xDescription = req.body.xDescription;
        }
      }
    }
    else console.warn("media url ignored", field, result.reason);
  }
  return media;
};

const refreshMedia = async (code: string, media: RequestedMedia, deps: ShortenDeps) => {
  if (!deps.saveMediaUrl) return;
  for (const kind of ["video", "image"] as const) {
    const accepted = media[kind];
    if (!accepted) continue;
    try {
      await deps.saveMediaUrl(code, kind, accepted);
    } catch (e: any) {
      console.error("media url save failed", e?.name);
    }
  }
};

export const shortenHandler = (deps: ShortenDeps) => async (req: Request, res: Response) => {
  const canonical = await deps.canonicalise(req.body.fullURL);
  if (!canonical.ok) {
    res.status(400).send({ error: REJECTION_MESSAGES[canonical.reason] });
    return;
  }

  const fullURL = canonical.url;
  const reserved = reservedCodeRequest(req, res);
  if (reserved.kind === "invalid") {
    res.sendStatus(400);
    return;
  }
  const media = requestedMedia(req, res, fullURL, deps);
  if (reserved.kind === "bind") {
    if (!deps.bindStore) {
      res.sendStatus(501);
      return;
    }
    const platform = parsePost(fullURL)?.platform;
    const mediaPending = reserved.mediaPending && (platform === "instagram" || platform === "x");
    const nowMs = deps.nowMs?.() ?? Date.now();
    const outcome = await bindReservedCode(deps.bindStore, reserved.code, fullURL, media, mediaPending, nowMs);
    if (!outcome.bound) {
      res.status(409).send({ error: BIND_REFUSED_MESSAGE });
      return;
    }
    res.send({ url: reserved.code });
    return;
  }
  for (let attempt = 0; attempt < (deps.maxCodeAttempts ?? 5); attempt++) {
    const existing = await deps.findCodeByFullURL(fullURL);
    if (existing) {
      await refreshMedia(existing, media, deps);
      res.send({ url: existing });
      return;
    }

    const code = deps.generateCode();
    if (await deps.createShortUrl(code, fullURL, media)) {
      res.send({ url: code });
      return;
    }
  }
  res.sendStatus(503);
};
