import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { botShortenLimits, selectShortenLimit, tokenMatches } from "../dist/botShorten.js";
import { createRateLimit } from "../dist/rateLimit.js";

const TOKEN = "correct-horse-battery-staple";

const withGate = async (expectedToken, run) => {
  const used = [];
  const bucket = (name) => (req, res, next) => {
    used.push(name);
    next();
  };
  const app = express();
  app.post("/shorten", selectShortenLimit(expectedToken, bucket("shorten-bot"), bucket("shorten")), (req, res) =>
    res.send({ url: "abc" })
  );
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${server.address().port}/shorten`, used);
  } finally {
    server.close();
  }
};

const post = (url, headers = {}) => fetch(url, { method: "POST", headers });

test("a valid bot token uses the bot bucket and skips the public limits", async () => {
  await withGate(TOKEN, async (url, used) => {
    const res = await post(url, { "x-bot-token": TOKEN });
    assert.equal(res.status, 200);
    assert.deepEqual(used, ["shorten-bot"]);
  });
});

test("a wrong bot token is rejected with 401 and never reaches the public limits", async () => {
  await withGate(TOKEN, async (url, used) => {
    for (const given of ["wrong", `${TOKEN}x`, ""]) {
      const res = await post(url, { "x-bot-token": given });
      assert.equal(res.status, 401);
    }
    assert.deepEqual(used, []);
  });
});

test("a request without a bot token uses the public limits unchanged", async () => {
  await withGate(TOKEN, async (url, used) => {
    const res = await post(url);
    assert.equal(res.status, 200);
    assert.deepEqual(used, ["shorten"]);
  });
});

test("with no configured token the bot path is disabled", async () => {
  for (const expected of [undefined, ""]) {
    await withGate(expected, async (url, used) => {
      assert.equal((await post(url, { "x-bot-token": TOKEN })).status, 401);
      assert.equal((await post(url, { "x-bot-token": "" })).status, 401);
      assert.equal((await post(url)).status, 200);
      assert.deepEqual(used, ["shorten"]);
    });
  }
});

test("token comparison accepts only the exact token, whatever the length", () => {
  assert.equal(tokenMatches(TOKEN, TOKEN), true);
  assert.equal(tokenMatches(TOKEN, TOKEN.slice(0, -1)), false);
  assert.equal(tokenMatches(TOKEN, `${TOKEN}${TOKEN}`), false);
  assert.equal(tokenMatches("é", "e"), false);
});

const withBotLimits = async (hourly, daily, run) => {
  const counts = new Map();
  const hit = async (key, windowSeconds) => {
    const id = `${key}:${windowSeconds}`;
    counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts.get(id);
  };
  const app = express();
  app.post("/shorten", createRateLimit(hit)(...botShortenLimits(hourly, daily)), (req, res) => res.send({ url: "abc" }));
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${server.address().port}/shorten`, counts);
  } finally {
    server.close();
  }
};

test("the bot hourly bucket answers 429 with a one hour Retry-After once exceeded", async () => {
  await withBotLimits(2, 10, async (url, counts) => {
    assert.equal((await post(url)).status, 200);
    assert.equal((await post(url)).status, 200);
    const res = await post(url);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), "3600");
    assert.equal(counts.get("shorten-bot:all:86400"), 2);
  });
});

test("the bot daily bucket is still enforced under the hourly limit", async () => {
  await withBotLimits(10, 2, async (url) => {
    assert.equal((await post(url)).status, 200);
    assert.equal((await post(url)).status, 200);
    const res = await post(url);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), "86400");
  });
});

test("the bot buckets are global and separate from the public shorten buckets", () => {
  for (const limit of botShortenLimits(60, 300)) {
    assert.equal(limit.name, "shorten-bot");
    assert.equal(limit.perIp, false);
  }
  assert.deepEqual(
    botShortenLimits(60, 300).map((l) => [l.max, l.windowSeconds]),
    [[60, 3600], [300, 86400]]
  );
});
