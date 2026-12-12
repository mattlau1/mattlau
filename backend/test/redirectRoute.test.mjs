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
    const res = await fetch(`${base}/r/abc`, { headers: { "user-agent": "Slackbot-LinkExpanding 1.0" }, redirect: "manual" });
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

const IG_VIDEO = "https://scontent.cdninstagram.com/v/video.mp4";
const IMAGE_ONLY = "https://p16.tiktokcdn.com/image.jpeg";
const storedEmbed = (extra) => ({
  embed: { platform: "instagram", title: "t", description: "d", ...extra },
  embedExpiresAt: 1_800_000_000 + 600,
});
const linkWith = (extra) => ({ loadLink: async () => ({ fullURL: "https://www.instagram.com/reel/CuE2WNQs6vH/", ...storedEmbed(extra) }) });
const get = (base, ua) => fetch(`${base}/r/abc`, { headers: ua ? { "user-agent": ua } : {}, redirect: "manual" });

test("Discordbot gets the og:video page for an Instagram video", async () => {
  const { deps } = makeDeps(linkWith({ image: "https://x.cdninstagram.com/i.jpg", video: { url: IG_VIDEO, width: 720, height: 1280 } }));
  await withServer(deps, async (base) => {
    const res = await get(base, "Mozilla/5.0 (compatible; Discordbot/2.0)");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const html = await res.text();
    assert.match(html, /<meta property="og:type" content="video.other">/);
    assert.match(html, /<meta property="og:video" content="https:\/\/scontent.cdninstagram.com\/v\/video.mp4">/);
    assert.match(html, /<meta property="og:video:type" content="video\/mp4">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/x.cdninstagram.com\/i.jpg">/);
    assert.doesNotMatch(html, /og:title|og:description|og:site_name|theme-color/);
  });
});

test("Discordbot with an X video is still redirected to the video file", async () => {
  const X_VIDEO = "https://video.twimg.com/v.mp4";
  const { deps } = makeDeps({ loadLink: async () => ({ fullURL: "https://x.com/i/status/20", embed: { platform: "x", title: "t", description: "d", video: { url: X_VIDEO, width: 1, height: 1 } }, embedExpiresAt: 1_800_000_600 }) });
  await withServer(deps, async (base) => {
    const res = await get(base, "Discordbot/2.0");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), X_VIDEO);
  });
});

const X_POST = "https://x.com/i/status/20";
const xLink = { loadLink: async () => ({ fullURL: X_POST, embed: { platform: "x", title: "t", description: "d" }, embedExpiresAt: 1_800_000_600 }) };

test("Discordbot with no video is redirected to the original post", async () => {
  const { deps } = makeDeps(xLink);
  await withServer(deps, async (base) => {
    const res = await get(base, "Discordbot/2.0");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), X_POST);
  });
});

for (const ua of ["Discordbot/2.0", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"]) {
  test(`Discordbot gets the card page for an Instagram image post (${ua})`, async () => {
    const { deps } = makeDeps(linkWith({ image: IMAGE_ONLY }));
    await withServer(deps, async (base) => {
      const res = await get(base, ua);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /<meta property="og:title"/);
      assert.match(html, /<meta property="og:image"/);
    });
  });
}

const YT_URL = "https://youtu.be/dQw4w9WgXcQ";
const youtubeLink = { loadLink: async () => ({ fullURL: YT_URL, embed: { platform: "youtube", title: "Rick", description: "" }, embedExpiresAt: 1_800_000_600 }) };

test("Discordbot gets the YouTube player page", async () => {
  const { deps } = makeDeps(youtubeLink);
  await withServer(deps, async (base) => {
    const res = await get(base, "Discordbot/2.0");
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /og:video:secure_url" content="https:\/\/www.youtube.com\/embed\/dQw4w9WgXcQ"/);
    assert.match(html, /twitter:player" content="https:\/\/www.youtube.com\/embed\/dQw4w9WgXcQ"/);
    assert.match(html, /og:title" content="Rick"/);
    assert.match(html, /i.ytimg.com\/vi\/dQw4w9WgXcQ\/hqdefault.jpg/);
  });
});

test("other crawlers get a plain redirect for YouTube", async () => {
  const { deps } = makeDeps(youtubeLink);
  await withServer(deps, async (base) => {
    const res = await get(base, "Slackbot-LinkExpanding 1.0");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), YT_URL);
  });
});

test("other crawlers keep the og page even with a video", async () => {
  const { deps } = makeDeps(linkWith({ video: { url: IG_VIDEO, width: 1, height: 1 } }));
  await withServer(deps, async (base) => {
    for (const ua of ["Slackbot-LinkExpanding 1.0", "TelegramBot (like TwitterBot)", "WhatsApp/2.23", "Twitterbot/1.0", "facebookexternalhit/1.1"]) {
      const res = await get(base, ua);
      assert.equal(res.status, 200, ua);
      assert.match(await res.text(), /og:video/);
    }
  });
});
