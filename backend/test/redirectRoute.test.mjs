import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createRedirectRouter } from "../dist/routes/redirect.js";
import { makeDeps } from "./embedHelpers.mjs";

const withServer = async (deps, run) => {
  const app = express();
  app.use(createRedirectRouter(deps));
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
};

test("a crawler gets 200 HTML with og tags", async () => {
  const { deps } = makeDeps();
  await withServer(deps, async (base) => {
    const res = await fetch(`${base}/r/abc`, { headers: { "user-agent": "Mozilla/5.0 (compatible; Discordbot/2.0)" }, redirect: "manual" });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/html/);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.match(await res.text(), /og:video/);
  });
});

test("a crawler gets the plain 302 when the cap is reached", async () => {
  const { deps } = makeDeps({ consumeFetchBudget: async () => false });
  await withServer(deps, async (base) => {
    const res = await fetch(`${base}/r/abc`, { headers: { "user-agent": "Discordbot/2.0" }, redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "https://www.instagram.com/reel/CuE2WNQs6vH/");
  });
});
