import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import express from "express";
import { doc } from "../dist/dynamo.js";
import { bindReservedCode, reserveHandler, MAX_RESERVE_COUNT, RESERVATION_TTL_SECONDS } from "../dist/reservations.js";
import { bindCode, getLinkForCrawler } from "../dist/shortUrls.js";
import { shortenHandler } from "../dist/shortenHandler.js";
import { resolveCrawlerResponse, resolveVisitorTarget } from "../dist/embed/resolveCrawler.js";
import { createRedirectRouter } from "../dist/routes/redirect.js";
import { LIVE_WAIT_TIMING, MEDIA_PENDING_MS } from "../dist/pendingLink.js";
import shortenerModule from "../dist/routes/shortener.js";

const shortenerRoutes = shortenerModule.default;
import { FakeLinkStore, CODE, T0 } from "./fakeLinkStore.mjs";

const POST = "https://www.instagram.com/p/CuE2WNQs6vH/";
const TIMING = { pollMs: 250, capMs: 4000, responseBudgetMs: 5000 };

const withApp = async (setup, run) => {
  const app = express();
  app.use(express.json());
  setup(app);
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
};

const post = (base, path, body, headers = {}) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

const reserveStore = (overrides = {}) => {
  const calls = { claimed: [], released: [], put: [] };
  let n = 0;
  const store = {
    claimOutstanding: async (count) => {
      calls.claimed.push(count);
      return true;
    },
    releaseOutstanding: async (count, at) => {
      calls.released.push([count, at]);
    },
    putReservedCode: async (code) => {
      calls.put.push(code);
      return true;
    },
    generateCode: () => `code${n++}`,
    nowMs: () => T0,
    ...overrides,
  };
  return { store, calls };
};

test("reserve rejects a count outside 1..50 with 400 and claims nothing", async () => {
  const { store, calls } = reserveStore();
  await withApp((app) => app.post("/codes/reserve", reserveHandler(store)), async (base) => {
    for (const count of [0, MAX_RESERVE_COUNT + 1, 1.5, "3", -1]) {
      assert.equal((await post(base, "/codes/reserve", { count })).status, 400, `count ${count}`);
    }
  });
  assert.deepEqual(calls.claimed, []);
});

test("reserve returns the requested codes with their expiry and defaults to one", async () => {
  const { store } = reserveStore();
  await withApp((app) => app.post("/codes/reserve", reserveHandler(store)), async (base) => {
    assert.deepEqual(await (await post(base, "/codes/reserve", {})).json(), {
      codes: ["code0"],
      expiresAt: Math.floor(T0 / 1000) + RESERVATION_TTL_SECONDS,
    });
    assert.deepEqual((await (await post(base, "/codes/reserve", { count: 3 })).json()).codes, ["code1", "code2", "code3"]);
  });
});

test("reserve answers 429 when the outstanding cap is full", async () => {
  const { store, calls } = reserveStore({ claimOutstanding: async () => false });
  await withApp((app) => app.post("/codes/reserve", reserveHandler(store)), async (base) => {
    assert.equal((await post(base, "/codes/reserve", { count: 2 })).status, 429);
  });
  assert.deepEqual(calls.put, []);
});

test("reserve retries collisions and releases claims it could not fill", async () => {
  const taken = new Set(["code0", "code1", "code3", "code4", "code5", "code6", "code7"]);
  const { store, calls } = reserveStore({ putReservedCode: async (code) => !taken.has(code) });
  await withApp((app) => app.post("/codes/reserve", reserveHandler(store)), async (base) => {
    assert.deepEqual((await (await post(base, "/codes/reserve", { count: 3 })).json()).codes, ["code2"]);
  });
  assert.deepEqual(calls.released, [[2, T0]]);
});

const recordingBindStore = (outcome = { bound: true }) => {
  const ops = [];
  return {
    ops,
    store: {
      bindCode: async (code, url, pendingUntil, nowMs) => {
        ops.push(["bind", pendingUntil === undefined ? undefined : pendingUntil - nowMs]);
        return outcome;
      },
      saveMediaUrl: async (code, kind) => {
        ops.push(["media", kind]);
        return true;
      },
      clearMediaPending: async () => {
        ops.push(["clear"]);
      },
      claimOutstanding: async () => true,
      releaseOutstanding: async (count, at) => {
        ops.push(["release", count, at]);
      },
    },
  };
};

const VIDEO = { url: "https://scontent.cdninstagram.com/v.mp4", expiresAt: 1 };
const IMAGE = { url: "https://scontent.cdninstagram.com/i.jpg", expiresAt: 1 };

test("bind marks media pending before saving media and clears it only once the video is stored", async () => {
  const cases = [
    [{}, false, [["bind", undefined]]],
    [{}, true, [["bind", MEDIA_PENDING_MS]]],
    [{ image: IMAGE }, true, [["bind", MEDIA_PENDING_MS], ["media", "image"]]],
    [{ image: IMAGE }, false, [["bind", MEDIA_PENDING_MS], ["media", "image"], ["clear"]]],
    [{ video: VIDEO, image: IMAGE }, true, [["bind", MEDIA_PENDING_MS], ["media", "video"], ["media", "image"], ["clear"]]],
  ];
  for (const [media, mediaPending, expected] of cases) {
    const { store, ops } = recordingBindStore();
    await bindReservedCode(store, CODE, POST, media, mediaPending, T0);
    assert.deepEqual(ops, expected);
  }
});

test("the first bind of a reservation releases one outstanding slot; a refused bind does nothing else", async () => {
  const first = recordingBindStore({ bound: true, firstBindOfReservedAt: T0 - 5000 });
  await bindReservedCode(first.store, CODE, POST, {}, false, T0);
  assert.deepEqual(first.ops, [["bind", undefined], ["release", 1, T0 - 5000]]);
  const refused = recordingBindStore({ bound: false });
  await bindReservedCode(refused.store, CODE, POST, { video: VIDEO }, true, T0);
  assert.deepEqual(refused.ops, [["bind", MEDIA_PENDING_MS]]);
});

test("rebinding the same URL with mediaPending keeps mediaPendingUntil and releases nothing", async (t) => {
  const rebind = recordingBindStore({ bound: true });
  await bindReservedCode(rebind.store, CODE, POST, {}, true, T0);
  assert.deepEqual(rebind.ops, [["bind", MEDIA_PENDING_MS]]);

  process.env.SHORT_URLS_TABLE = "links";
  const sent = [];
  t.mock.method(doc, "send", async (command) => {
    sent.push(command.input);
    return { Attributes: { code: CODE, reservedAt: T0 - 1000, fullURL: POST, mediaPendingUntil: T0 + 2000 } };
  });
  assert.deepEqual(await bindCode(CODE, POST, T0 + MEDIA_PENDING_MS, T0), { bound: true, firstBindOfReservedAt: undefined });
  assert.match(sent[0].UpdateExpression, /mediaPendingUntil = :pendingUntil/);
  assert.doesNotMatch(sent[0].UpdateExpression.split("REMOVE")[1], /mediaPendingUntil/);
});

test("bindCode only binds an open reservation or rebinds the same URL", async (t) => {
  process.env.SHORT_URLS_TABLE = "links";
  const sent = [];
  t.mock.method(doc, "send", async (command) => {
    sent.push(command.input);
    if (sent.length === 2) throw Object.assign(new Error("taken"), { name: "ConditionalCheckFailedException" });
    return { Attributes: { code: CODE, reservedAt: T0 - 1000 } };
  });
  assert.deepEqual(await bindCode(CODE, POST, T0 + MEDIA_PENDING_MS, T0), { bound: true, firstBindOfReservedAt: T0 - 1000 });
  assert.deepEqual(await bindCode(CODE, "https://www.instagram.com/p/Other/", undefined, T0), { bound: false });
  assert.equal(
    sent[0].ConditionExpression,
    "attribute_exists(reservedAt) AND (fullURL = :u OR (attribute_not_exists(fullURL) AND reservationExpiresAt > :nowSeconds))"
  );
  assert.equal(sent[0].ExpressionAttributeValues[":pendingUntil"], T0 + MEDIA_PENDING_MS);
});

const shortenApp = (bindOutcome, bot = true) => {
  const { store, ops } = recordingBindStore(bindOutcome);
  const created = [];
  const handler = shortenHandler({
    canonicalise: async (url) => ({ ok: true, url }),
    findCodeByFullURL: async () => undefined,
    createShortUrl: async (code, url) => {
      created.push([code, url]);
      return true;
    },
    generateCode: () => "fresh",
    bindStore: store,
    nowMs: () => T0,
  });
  const setup = (app) =>
    app.post("/shorten", (req, res, next) => {
      res.locals.botAuthenticated = bot;
      next();
    }, handler);
  return { setup, ops, created };
};

test("the bot binds a reserved code, rebinding the same URL is idempotent and a different URL gets 409", async () => {
  const ok = shortenApp({ bound: true });
  await withApp(ok.setup, async (base) => {
    for (let i = 0; i < 2; i++) {
      const res = await post(base, "/shorten", { fullURL: POST, code: CODE, mediaPending: true });
      assert.deepEqual(await res.json(), { url: CODE });
    }
  });
  assert.deepEqual(ok.ops, [["bind", MEDIA_PENDING_MS], ["bind", MEDIA_PENDING_MS]]);
  assert.deepEqual(ok.created, []);
  const refused = shortenApp({ bound: false });
  await withApp(refused.setup, async (base) => {
    assert.equal((await post(base, "/shorten", { fullURL: POST, code: CODE })).status, 409);
  });
});

test("a malformed code or mediaPending from the bot is a 400; from the public it is ignored", async () => {
  const bot = shortenApp({ bound: true });
  await withApp(bot.setup, async (base) => {
    for (const body of [{ code: "bad code!" }, { code: 7 }, { code: CODE, mediaPending: "yes" }]) {
      assert.equal((await post(base, "/shorten", { fullURL: POST, ...body })).status, 400);
    }
  });
  const pub = shortenApp({ bound: true }, false);
  await withApp(pub.setup, async (base) => {
    assert.deepEqual(await (await post(base, "/shorten", { fullURL: POST, code: CODE, mediaPending: true })).json(), { url: "fresh" });
  });
  assert.deepEqual(pub.ops, []);
});

const waitDeps = (store, overrides = {}) => {
  const calls = { sleeps: 0, waits: 0, loads: 0 };
  const deps = {
    loadLink: async () => {
      calls.loads += 1;
      return store.read();
    },
    saveEmbed: async () => {},
    consumeFetchBudget: async () => true,
    consumeWaitBudget: async () => {
      calls.waits += 1;
      return true;
    },
    sleep: async (ms) => {
      calls.sleeps += 1;
      store.nowMs += ms;
    },
    waitTiming: TIMING,
    fetch: async () => {
      throw new Error("offline");
    },
    nowMs: () => store.nowMs,
    timeoutMs: 3000,
    ...overrides,
  };
  return { deps, calls };
};

test("unknown and expired codes redirect at once without waiting, as before", async () => {
  const unknown = new FakeLinkStore();
  unknown.row = undefined;
  const expired = new FakeLinkStore({ reservedAt: T0 - 31 * 86400 * 1000 });
  for (const store of [unknown, expired]) {
    const { deps, calls } = waitDeps(store);
    assert.deepEqual(await resolveCrawlerResponse(CODE, deps), { kind: "redirect", url: undefined });
    assert.deepEqual(calls, { sleeps: 0, waits: 0, loads: 1 });
    assert.equal(await resolveVisitorTarget(CODE, deps, async () => "never"), undefined);
  }
});

test("a pooled reservation hours old still waits for its bind, at most 4 s, and counts one wait", async () => {
  const cold = new FakeLinkStore();
  const { deps, calls } = waitDeps(cold);
  const response = await resolveCrawlerResponse(CODE, deps);
  assert.deepEqual(response, { kind: "redirect", url: undefined, pending: true });
  assert.equal(cold.nowMs - T0, TIMING.capMs);
  assert.equal(calls.waits, 1);

  const visitor = new FakeLinkStore();
  const visitorDeps = waitDeps(visitor, {
    sleep: async (ms) => {
      visitor.nowMs += ms;
      if (visitor.nowMs - T0 >= 1500) visitor.apply({ kind: "bind", url: POST }, visitor.nowMs);
    },
  });
  assert.equal(await resolveVisitorTarget(CODE, visitorDeps.deps, async () => POST), POST);
  assert.ok(visitor.nowMs - T0 <= 1750);
});

test("with the daily wait cap spent, a pending code answers at once", async () => {
  const cold = new FakeLinkStore();
  const { deps, calls } = waitDeps(cold, { consumeWaitBudget: async () => false });
  assert.deepEqual(await resolveCrawlerResponse(CODE, deps), { kind: "redirect", url: undefined, pending: true });
  assert.equal(calls.sleeps, 0);
});

test("a pending crawler response is sent with Cache-Control no-store", async () => {
  const store = new FakeLinkStore();
  const { deps } = waitDeps(store, { waitTiming: { pollMs: 1, capMs: 5, responseBudgetMs: 5 } });
  await withApp((app) => app.use(createRedirectRouter(deps, { recordClick: async () => undefined })), async (base) => {
    const res = await fetch(`${base}/r/${CODE}`, { headers: { "user-agent": "Discordbot/2.0" }, redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("cache-control"), "no-store");
  });
});

test("GET /ping answers 204 without touching DynamoDB", async (t) => {
  const send = t.mock.method(doc, "send", async () => ({}));
  await withApp((app) => app.use(shortenerRoutes), async (base) => {
    const res = await fetch(`${base}/ping`);
    assert.equal(res.status, 204);
  });
  assert.equal(send.mock.callCount(), 0);
});

test("the reserve route is bot-only", async (t) => {
  const send = t.mock.method(doc, "send", async () => ({}));
  await withApp((app) => app.use(shortenerRoutes), async (base) => {
    assert.equal((await post(base, "/codes/reserve", { count: 1 })).status, 401);
  });
  assert.equal(send.mock.callCount(), 0);
});

test("CloudFront never caches backend responses: the backend behaviour uses the managed CachingDisabled policy and forwards all viewer values", () => {
  const template = readFileSync(new URL("../../infra/site.yaml", import.meta.url), "utf8");
  assert.doesNotMatch(template, /AWS::CloudFront::CachePolicy/);
  const defaultBehaviour = template.slice(template.indexOf("DefaultCacheBehavior:"), template.indexOf("CacheBehaviors:"));
  assert.match(defaultBehaviour, /TargetOriginId: backend/);
  assert.match(defaultBehaviour, /CachePolicyId: 4135ea2d-6df8-44a3-9df3-4b5a84be39ad\n/);
  assert.match(defaultBehaviour, /OriginRequestPolicyId: b689b0a8-53d0-40ab-baf2-68738e2966ac\n/);
  assert.match(defaultBehaviour, /AllowedMethods: \[GET, HEAD, OPTIONS, PUT, PATCH, POST, DELETE\]/);
});

test("reservations expire through the short-links table TTL", () => {
  const config = readFileSync(new URL("../serverless.yml", import.meta.url), "utf8");
  const table = config.slice(config.indexOf("    ShortUrlsTable:"), config.indexOf("    RateLimitsTable:"));
  assert.match(table, /TimeToLiveSpecification:\n\s+AttributeName: reservationExpiresAt\n\s+Enabled: true/);
});

const THROTTLE = () => Object.assign(new Error("slow down"), { name: "ProvisionedThroughputExceededException" });

const scriptedLoads = (store, script) => {
  const reads = [];
  const loadLink = async (code, options) => {
    reads.push({ consistent: options.consistent, atMs: store.nowMs - T0 });
    const step = script(reads.length, store);
    if (step instanceof Error) throw step;
    return store.read();
  };
  return { reads, loadLink };
};

test("the first read is strongly consistent and later polls are eventually consistent every 500 ms up to the 4 s cap", async (t) => {
  const cold = new FakeLinkStore();
  const { reads, loadLink } = scriptedLoads(cold, () => undefined);
  const { deps } = waitDeps(cold, { loadLink, waitTiming: LIVE_WAIT_TIMING });
  assert.deepEqual(await resolveCrawlerResponse(CODE, deps), { kind: "redirect", url: undefined, pending: true });
  assert.equal(LIVE_WAIT_TIMING.pollMs, 500);
  assert.deepEqual(
    reads,
    Array.from({ length: 1 + LIVE_WAIT_TIMING.capMs / 500 }, (_, i) => ({ consistent: i === 0, atMs: i * 500 }))
  );

  process.env.SHORT_URLS_TABLE = "links";
  const sent = [];
  t.mock.method(doc, "send", async (command) => {
    sent.push(command.input);
    return {};
  });
  await getLinkForCrawler(CODE);
  await getLinkForCrawler(CODE, { consistent: false });
  assert.deepEqual(sent.map((input) => input.ConsistentRead), [true, false]);
});

test("a throttled first read waits for the bind and then serves the link", async () => {
  const store = new FakeLinkStore();
  const { reads, loadLink } = scriptedLoads(store, (n, s) => {
    if (n === 1) return THROTTLE();
    if (s.nowMs - T0 >= 1000) s.apply({ kind: "bind", url: POST }, s.nowMs);
  });
  const { deps, calls } = waitDeps(store, { loadLink, waitTiming: LIVE_WAIT_TIMING });
  const response = await resolveCrawlerResponse(CODE, deps);
  assert.equal(response.pending, undefined);
  assert.equal(response.kind === "html" ? response.fullURL : response.url, POST);
  assert.equal(calls.waits, 1);
  assert.deepEqual(reads.at(-1), { consistent: false, atMs: 1000 });
});

test("reads throttled until the cap answer a pending redirect at 4 s", async () => {
  const store = new FakeLinkStore();
  store.apply({ kind: "bind", url: POST }, T0 - 1000);
  const { reads, loadLink } = scriptedLoads(store, () => THROTTLE());
  const { deps, calls } = waitDeps(store, { loadLink, waitTiming: LIVE_WAIT_TIMING });
  assert.deepEqual(await resolveCrawlerResponse(CODE, deps), { kind: "redirect", url: undefined, pending: true });
  assert.equal(store.nowMs - T0, LIVE_WAIT_TIMING.capMs);
  assert.equal(calls.waits, 1);
  assert.equal(reads.length, 1 + LIVE_WAIT_TIMING.capMs / LIVE_WAIT_TIMING.pollMs);
});

test("a throttled poll keeps waiting on the last row it saw", async () => {
  const store = new FakeLinkStore();
  const { loadLink } = scriptedLoads(store, (n, s) => {
    if (n === 2) return THROTTLE();
    if (n === 3) s.apply({ kind: "bind", url: POST }, s.nowMs);
  });
  const { deps } = waitDeps(store, { loadLink, waitTiming: LIVE_WAIT_TIMING });
  const response = await resolveCrawlerResponse(CODE, deps);
  assert.equal(response.pending, undefined);
  assert.equal(response.kind === "html" ? response.fullURL : response.url, POST);
  assert.equal(store.nowMs - T0, 1000);
});

test("a first read failing for another reason answers as an unknown code at once", async () => {
  const store = new FakeLinkStore();
  const { loadLink } = scriptedLoads(store, () => new Error("boom"));
  const { deps, calls } = waitDeps(store, { loadLink, waitTiming: LIVE_WAIT_TIMING });
  assert.deepEqual(await resolveCrawlerResponse(CODE, deps), { kind: "redirect", url: undefined });
  assert.deepEqual(calls, { sleeps: 0, waits: 0, loads: 0 });
});
