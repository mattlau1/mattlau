import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { selectShortenLimit, tokenMatches } from "../dist/botShorten.js";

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
