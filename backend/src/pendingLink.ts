import type { LinkRow } from "./embed/types";

export interface WaitTiming {
  pollMs: number;
  capMs: number;
  responseBudgetMs: number;
}

export const LIVE_WAIT_TIMING: WaitTiming = {
  pollMs: 500,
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

export interface ReadOptions {
  consistent: boolean;
}

export type LoadLink = (code: string, options: ReadOptions) => Promise<LinkRow | undefined>;

export interface Observation {
  row: LinkRow | undefined;
  throttled: boolean;
}

const THROTTLE_ERRORS = new Set(["ProvisionedThroughputExceededException", "ThrottlingException", "RequestLimitExceeded"]);

export const isThrottle = (e: unknown) => THROTTLE_ERRORS.has((e as { name?: string } | undefined)?.name ?? "");

export const firstObservation = (load: LoadLink, code: string): Promise<Observation> =>
  load(code, { consistent: true }).then(
    (row) => ({ row, throttled: false }),
    (e) => ({ row: undefined, throttled: isThrottle(e) })
  );

const completeness = (row: LinkRow | undefined) => {
  if (!row) return 0;
  if (row.fullURL === undefined) return row.reservedAt === undefined ? 1 : 2;
  const mediaFields = [row.videoUrl, row.imageUrl, row.embed].filter((field) => field !== undefined).length;
  return 10 + mediaFields + (row.mediaPendingUntil === undefined ? 1 : 0);
};

export const isStalerThan = (candidate: LinkRow | undefined, known: LinkRow | undefined) => completeness(candidate) < completeness(known);

const pollObservation = (load: LoadLink, code: string, previous: Observation): Promise<Observation> =>
  load(code, { consistent: false }).then(
    (row) => (isStalerThan(row, previous.row) ? { row: previous.row, throttled: false } : { row, throttled: false }),
    () => previous
  );

export const mustWait = (observation: Observation, nowMs: number) => observation.throttled || isPending(observation.row, nowMs);

export interface WaitResult {
  row: LinkRow | undefined;
  stillWaiting: boolean;
}

export const waitWhile = async (
  first: Observation,
  load: LoadLink,
  code: string,
  stillWaiting: (row: LinkRow | undefined, nowMs: number) => boolean,
  deadlineMs: number,
  clock: WaitClock,
  pollMs: number
): Promise<WaitResult> => {
  let observation = first;
  while (observation.throttled || stillWaiting(observation.row, clock.nowMs())) {
    const remaining = deadlineMs - clock.nowMs();
    if (remaining <= 0) return { row: observation.row, stillWaiting: true };
    await clock.sleep(Math.min(pollMs, remaining));
    observation = await pollObservation(load, code, observation);
  }
  return { row: observation.row, stillWaiting: false };
};

export const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
