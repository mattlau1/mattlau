import { Request, Response } from "express";
import { MEDIA_PENDING_MS } from "./pendingLink";
import type { AcceptedMediaUrl, MediaKind, RequestedMedia } from "./embed/signedMediaUrl";

export const RESERVATION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MAX_OUTSTANDING_RESERVATIONS = 200;
export const MAX_RESERVE_COUNT = 50;
export const RESERVE_COLLISION_TRIES = 5;

export interface BindOutcome {
  bound: boolean;
  firstBindOfReservedAt?: number;
}

export interface OutstandingCounter {
  claimOutstanding(count: number, nowMs: number): Promise<boolean>;
  releaseOutstanding(count: number, reservedAtMs: number): Promise<void>;
}

export interface BindStore extends OutstandingCounter {
  bindCode(code: string, fullURL: string, mediaPendingUntil: number | undefined, nowMs: number): Promise<BindOutcome>;
  saveMediaUrl(code: string, kind: MediaKind, media: AcceptedMediaUrl): Promise<boolean>;
  clearMediaPending(code: string, fullURL: string): Promise<void>;
}

export interface ReserveStore extends OutstandingCounter {
  putReservedCode(code: string, nowMs: number): Promise<boolean>;
  generateCode(): string;
  nowMs(): number;
}

const MEDIA_KINDS = ["video", "image"] as const;

type FailureLabel = "media url save failed" | "clear media pending failed" | "release reservation failed";

const logFailure = (label: FailureLabel) => (e: any) => console.error(label, e?.name);

export const bindReservedCode = async (
  store: BindStore,
  code: string,
  fullURL: string,
  media: RequestedMedia,
  mediaPending: boolean,
  nowMs: number
): Promise<BindOutcome> => {
  const mediaExpected = mediaPending || MEDIA_KINDS.some((kind) => media[kind] !== undefined);
  const outcome = await store.bindCode(code, fullURL, mediaExpected ? nowMs + MEDIA_PENDING_MS : undefined, nowMs);
  if (!outcome.bound) return outcome;
  for (const kind of MEDIA_KINDS) {
    const accepted = media[kind];
    if (accepted) await store.saveMediaUrl(code, kind, accepted).catch(logFailure("media url save failed"));
  }
  if (mediaExpected && (!mediaPending || media.video !== undefined)) {
    await store.clearMediaPending(code, fullURL).catch(logFailure("clear media pending failed"));
  }
  if (outcome.firstBindOfReservedAt !== undefined) {
    await store.releaseOutstanding(1, outcome.firstBindOfReservedAt).catch(logFailure("release reservation failed"));
  }
  return outcome;
};

const reserveCount = (body: unknown) => {
  const count = (body as { count?: unknown } | undefined)?.count ?? 1;
  return typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= MAX_RESERVE_COUNT ? count : undefined;
};

const reserveOne = async (store: ReserveStore, nowMs: number) => {
  for (let attempt = 0; attempt < RESERVE_COLLISION_TRIES; attempt++) {
    const code = store.generateCode();
    if (await store.putReservedCode(code, nowMs)) return code;
  }
  return undefined;
};

export const reserveHandler = (store: ReserveStore) => async (req: Request, res: Response) => {
  const count = reserveCount(req.body);
  if (count === undefined) {
    res.status(400).send({ error: `count must be an integer from 1 to ${MAX_RESERVE_COUNT}` });
    return;
  }
  const nowMs = store.nowMs();
  if (!(await store.claimOutstanding(count, nowMs))) {
    res.set("Retry-After", "3600");
    res.sendStatus(429);
    return;
  }
  const codes: string[] = [];
  try {
    while (codes.length < count) {
      const code = await reserveOne(store, nowMs);
      if (code === undefined) break;
      codes.push(code);
    }
  } finally {
    if (codes.length < count) {
      await store.releaseOutstanding(count - codes.length, nowMs).catch(logFailure("release reservation failed"));
    }
  }
  if (codes.length === 0) {
    res.sendStatus(503);
    return;
  }
  res.send({ codes, expiresAt: Math.floor(nowMs / 1000) + RESERVATION_TTL_SECONDS });
};
