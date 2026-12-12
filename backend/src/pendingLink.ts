import type { LinkRow } from "./embed/types";

export interface WaitTiming {
  pollMs: number;
  capMs: number;
  responseBudgetMs: number;
}

export const LIVE_WAIT_TIMING: WaitTiming = {
  pollMs: 250,
  capMs: 4000,
  responseBudgetMs: 5000,
};

export const MEDIA_PENDING_MS = 10_000;

export interface WaitClock {
  nowMs(): number;
  sleep(ms: number): Promise<void>;
}

export const isAwaitingBinding = (row: LinkRow | undefined, nowMs: number) =>
  !!row &&
  row.fullURL === undefined &&
  row.reservedAt !== undefined &&
  (row.reservationExpiresAt === undefined || row.reservationExpiresAt * 1000 > nowMs);

export const isAwaitingMedia = (row: LinkRow | undefined, nowMs: number) =>
  !!row && row.fullURL !== undefined && (row.mediaPendingUntil ?? 0) > nowMs;

export const isPending = (row: LinkRow | undefined, nowMs: number) =>
  isAwaitingBinding(row, nowMs) || isAwaitingMedia(row, nowMs);

export interface WaitResult {
  row: LinkRow | undefined;
  stillWaiting: boolean;
}

export const waitWhile = async (
  first: LinkRow | undefined,
  reload: () => Promise<LinkRow | undefined>,
  stillWaiting: (row: LinkRow | undefined, nowMs: number) => boolean,
  deadlineMs: number,
  clock: WaitClock,
  pollMs: number
): Promise<WaitResult> => {
  let row = first;
  while (stillWaiting(row, clock.nowMs())) {
    const remaining = deadlineMs - clock.nowMs();
    if (remaining <= 0) return { row, stillWaiting: true };
    await clock.sleep(Math.min(pollMs, remaining));
    const previous = row;
    row = await reload().catch(() => previous);
  }
  return { row, stillWaiting: false };
};

export const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
