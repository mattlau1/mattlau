import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveCrawlerResponse } from "../dist/embed/resolveCrawler.js";
import { bindReservedCode } from "../dist/reservations.js";
import { acceptSignedMediaUrl } from "../dist/embed/signedMediaUrl.js";
import { isPending, LIVE_WAIT_TIMING, MEDIA_PENDING_MS } from "../dist/pendingLink.js";
import { fixture, okResponse } from "./embedHelpers.mjs";
import { FakeLinkStore, CODE, T0 } from "./fakeLinkStore.mjs";

const TIMING = LIVE_WAIT_TIMING;
const WAIT_LIMIT_MS = Math.min(TIMING.capMs, TIMING.responseBudgetMs);
const MAX_READS = 1 + WAIT_LIMIT_MS / TIMING.pollMs;
const POST = "https://www.instagram.com/p/CuE2WNQs6vH/";
const RIVAL = "https://www.instagram.com/p/RivalPost123/";
const VIDEO_URL = `https://scontent-syd2-1.cdninstagram.com/o1/v/t16/f2/m86/clip.mp4?efg=abc&oe=${(Math.floor(T0 / 1000) + 3600).toString(16)}&oh=00_x`;
const IMAGE_FIXTURE = fixture("instagram-image-embed.html");

const PRE_LONG = "pre-long";
const PRE = "pre";
const NEVER = "never";
const SLOTS = [PRE_LONG, PRE, ...Array.from({ length: MAX_READS }, (_, i) => i), NEVER];
const SLOT_ORDER = new Map(SLOTS.map((slot, i) => [slot, i]));
const PRE_TIMES = { [PRE_LONG]: T0 - MEDIA_PENDING_MS - 1000, [PRE]: T0 - 500 };

const recordOps = async (fullURL, media, mediaPending) => {
  const ops = [];
  const recorder = {
    bindCode: async (code, url, pendingUntil, nowMs) => {
      ops.push({ kind: "bind", url, pendingOffset: pendingUntil === undefined ? undefined : pendingUntil - nowMs });
      return { bound: true };
    },
    saveMediaUrl: async (code, kind, accepted) => {
      ops.push({ kind: "media", mediaKind: kind, accepted });
      return true;
    },
    clearMediaPending: async (code, url) => {
      ops.push({ kind: "clear", url });
    },
    claimOutstanding: async () => true,
    releaseOutstanding: async () => {},
  };
  await bindReservedCode(recorder, CODE, fullURL, media, mediaPending, T0);
  return ops;
};

const video = acceptSignedMediaUrl(VIDEO_URL, Math.floor(T0 / 1000));
assert.ok(video.ok);

const CALLS = {
  pendingBind: await recordOps(POST, {}, true),
  plainBind: await recordOps(POST, {}, false),
  videoBind: await recordOps(POST, { video: video.media }, false),
  rival: await recordOps(RIVAL, {}, false),
};

const SCENARIOS = {
  "pending bind, then video": [CALLS.pendingBind, CALLS.videoBind],
  "plain bind, then video": [CALLS.plainBind, CALLS.videoBind],
  "bind with video in one call": [CALLS.videoBind],
  "pending bind, video never sent": [CALLS.pendingBind],
  "reserved code never bound": [],
};

const THIRTY_ONE_DAYS_MS = 31 * 24 * 60 * 60 * 1000;

const INITIAL_STATES = {
  "open reservation": { make: () => new FakeLinkStore(), rivalSlots: SLOTS },
  "unknown code": {
    make: () => {
      const store = new FakeLinkStore();
      store.row = undefined;
      return store;
    },
    rivalSlots: [NEVER],
  },
  "expired reservation": { make: () => new FakeLinkStore({ reservedAt: T0 - THIRTY_ONE_DAYS_MS }), rivalSlots: [NEVER] },
  "bound elsewhere": {
    make: () => {
      const store = new FakeLinkStore();
      CALLS.rival.forEach((op) => store.apply(op, PRE_TIMES[PRE_LONG] - 1000));
      return store;
    },
    rivalSlots: [NEVER],
  },
};

const nonDecreasingAssignments = function* (count, from = 0) {
  if (count === 0) {
    yield [];
    return;
  }
  for (let i = from; i < SLOTS.length; i++) {
    for (const rest of nonDecreasingAssignments(count - 1, i)) yield [SLOTS[i], ...rest];
  }
};

const runCase = async (makeStore, calls, slots, rivalSlot, waitBudget) => {
  const store = makeStore();
  const steps = [];
  let index = 0;
  calls.forEach((ops, call) => ops.forEach((op) => steps.push({ op, call, slot: slots[index++] })));
  steps.push(...CALLS.rival.map((op) => ({ op, call: "rival", slot: rivalSlot })));
  steps.sort((a, b) => SLOT_ORDER.get(a.slot) - SLOT_ORDER.get(b.slot));

  const failedCalls = new Set();
  const applySlot = (slot, nowMs) => {
    for (const step of steps.filter((s) => s.slot === slot)) {
      if (failedCalls.has(step.call)) continue;
      if (step.op.kind === "bind" && !(step.call in store.pendingBeforeCall)) {
        store.pendingBeforeCall[step.call] =
          store.row?.fullURL === undefined ? nowMs + (step.op.pendingOffset ?? -Infinity) : store.row?.mediaPendingUntil ?? -Infinity;
      }
      if (!store.apply(step.op, nowMs)) failedCalls.add(step.call);
    }
  };
  applySlot(PRE_LONG, PRE_TIMES[PRE_LONG]);
  applySlot(PRE, PRE_TIMES[PRE]);

  let reads = 0;
  let firstRead;
  let lastRead;
  let waitCalls = 0;
  const sleeps = [];
  const deps = {
    loadLink: async () => {
      const row = store.read();
      const read = { row, atMs: store.nowMs };
      firstRead ??= read;
      lastRead = read;
      applySlot(reads, store.nowMs);
      reads += 1;
      return row;
    },
    saveEmbed: async (code, embed) => {
      store.saved.push({ embed, row: store.read() });
    },
    consumeFetchBudget: async () => true,
    consumeWaitBudget: async () => {
      waitCalls += 1;
      return waitBudget;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
      store.nowMs += ms;
    },
    waitTiming: TIMING,
    fetch: async () => okResponse(IMAGE_FIXTURE),
    nowMs: () => store.nowMs,
    timeoutMs: 3000,
  };
  const response = await resolveCrawlerResponse(CODE, deps);
  return { store, response, reads, waitCalls, sleeps, firstRead, lastRead, elapsed: store.nowMs - T0 };
};

const responseUrl = (response) => (response.kind === "html" ? response.fullURL : response.url);

const checkProperties = (label, calls, result, waitBudget) => {
  const { store, response, waitCalls, elapsed, sleeps, firstRead, lastRead } = result;
  const videoCall = calls.indexOf(CALLS.videoBind);
  const storedAt = store.videoStoredAt;
  const mediaPendingUntil = (videoCall === -1 ? undefined : store.pendingBeforeCall[videoCall]) ?? -Infinity;
  const conditionHolds = waitBudget && storedAt !== undefined && storedAt < T0 + TIMING.capMs && storedAt < mediaPendingUntil;
  if (conditionHolds) {
    assert.equal(response.kind, "html", `${label}: (a) expected an embed page`);
    assert.match(response.html, /og:video/, `${label}: (a) video stored at ${storedAt - T0} ms missing`);
    assert.ok(response.html.includes("clip.mp4"), `${label}: (a) wrong video`);
  }

  if (isPending(lastRead.row, lastRead.atMs)) assert.equal(response.pending, true, `${label}: (b) last read pending but response not marked pending`);
  if (response.pending) assert.equal(store.saved.length, 0, `${label}: (b) pending response was cached`);
  assert.ok(store.saved.length <= 1, `${label}: (b) saved ${store.saved.length} times`);

  assert.ok(store.boundUrls.size <= 1, `${label}: (c) code bound to ${[...store.boundUrls].join(", ")}`);
  const url = responseUrl(response);
  assert.ok(url === undefined || store.boundUrls.has(url), `${label}: (c) served ${url}`);

  assert.ok(elapsed <= WAIT_LIMIT_MS, `${label}: (e) waited ${elapsed} ms`);
  assert.ok(sleeps.every((ms) => ms > 0 && ms <= TIMING.pollMs), `${label}: (e) sleeps ${sleeps}`);
  assert.ok(waitCalls <= 1, `${label}: wait budget consumed ${waitCalls} times`);
  if (!waitBudget) assert.equal(elapsed, 0, `${label}: waited without budget`);
  if (!isPending(firstRead.row, firstRead.atMs)) {
    assert.equal(elapsed, 0, `${label}: (d) waited ${elapsed} ms on a code that was not pending`);
    assert.equal(waitCalls, 0, `${label}: (d) spent wait budget on a code that was not pending`);
  }
};

test("interleaving from an open, unknown, expired or elsewhere-bound code: video appears when stored before the 4 s cap and before mediaPendingUntil; nothing pending is cached or served unmarked; one URL per code; a code not pending at first read never waits; wait stays under 4 s", async () => {
  let cases = 0;
  let videoGuaranteed = 0;
  for (const [initial, { make, rivalSlots }] of Object.entries(INITIAL_STATES)) {
    for (const [name, calls] of Object.entries(SCENARIOS)) {
      const opCount = calls.reduce((n, ops) => n + ops.length, 0);
      for (const slots of nonDecreasingAssignments(opCount)) {
        for (const rivalSlot of rivalSlots) {
          for (const waitBudget of [true, false]) {
            const label = `${initial} | ${name} | ops at ${slots.join(",")} | rival at ${rivalSlot} | budget ${waitBudget}`;
            const result = await runCase(make, calls, slots, rivalSlot, waitBudget);
            checkProperties(label, calls, result, waitBudget);
            cases += 1;
            if (result.response.kind === "html" && result.response.html.includes("clip.mp4")) videoGuaranteed += 1;
          }
        }
      }
    }
  }
  assert.ok(cases > 5000, `only ${cases} cases`);
  assert.ok(videoGuaranteed > 0);
});
