import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInstagramEmbedHtml } from "../dist/embed/instagram.js";
import { parseTweetJson } from "../dist/embed/x.js";
import { parseTikTokHtml } from "../dist/embed/tiktok.js";
import { buildTags } from "../dist/embed/renderPage.js";
import { fixture } from "./embedHelpers.mjs";

test("Instagram parser reads the video, poster, author and caption", () => {
  const embed = parseInstagramEmbedHtml(fixture("instagram-video-embed.html"));
  assert.equal(embed.platform, "instagram");
  assert.equal(embed.title, "@google");
  assert.match(embed.description, /^Introducing Ballroom in Focus/);
  assert.ok(embed.description.length <= 280);
  assert.match(embed.video.url, /^https:\/\/[^/]+\.fbcdn\.net\/.+\.mp4$/);
  assert.deepEqual([embed.video.width, embed.video.height], [720, 1280]);
  assert.match(embed.image, /\.jpg$/);
});

test("Instagram parser returns nothing for a login or error page", () => {
  assert.equal(parseInstagramEmbedHtml("<html><body>Log in to Instagram</body></html>"), undefined);
  assert.equal(parseInstagramEmbedHtml('"contextJSON":"not json"'), undefined);
});

test("X parser picks the highest-bitrate mp4 and its dimensions", () => {
  const embed = parseTweetJson(fixture("x-video-tweet.json"));
  assert.equal(embed.title, "Elon Musk (@elonmusk)");
  assert.equal(embed.description, "Entering Twitter HQ – let that sink in!");
  assert.match(embed.video.url, /\/1920x1080\/.+\.mp4/);
  assert.deepEqual([embed.video.width, embed.video.height], [1920, 1080]);
  assert.match(embed.image, /^https:\/\/pbs\.twimg\.com\//);
});

test("X parser gives an image-only embed for photo tweets", () => {
  const embed = parseTweetJson(fixture("x-photo-tweet.json"));
  assert.equal(embed.video, undefined);
  assert.match(embed.image, /^https:\/\/pbs\.twimg\.com\/media\//);
  assert.ok(!embed.description.includes("t.co"));
});

test("X parser rejects tombstones, non-JSON and media from other hosts", () => {
  assert.equal(parseTweetJson('{"__typename":"TweetTombstone"}'), undefined);
  assert.equal(parseTweetJson("<html>404</html>"), undefined);
  const hostile = JSON.parse(fixture("x-video-tweet.json"));
  hostile.mediaDetails[0].video_info.variants.forEach((v) => (v.url = "https://evil.example/v.mp4"));
  hostile.mediaDetails[0].media_url_https = "https://evil.example/a.jpg";
  const embed = parseTweetJson(JSON.stringify(hostile));
  assert.equal(embed.video, undefined);
  assert.equal(embed.image, undefined);
});

test("TikTok parser gives an image card and ignores a challenge page", () => {
  const embed = parseTikTokHtml(fixture("tiktok-video-page.html"), "7106594312292453675");
  assert.equal(embed.title, "TikTok (@tiktok)");
  assert.equal(embed.video, undefined);
  assert.match(embed.image, /tiktokcdn-us\.com/);
  assert.equal(parseTikTokHtml(fixture("tiktok-video-page.html"), "999"), undefined);
  assert.equal(parseTikTokHtml("<html><body>Please wait...</body></html>", "1"), undefined);
});

test("video embeds carry the tags Discord needs for an inline mp4", () => {
  const embed = parseTweetJson(fixture("x-video-tweet.json"));
  const keys = buildTags(embed, "https://x.com/a/status/1").map(([, key]) => key);
  for (const key of [
    "og:video",
    "og:video:secure_url",
    "og:video:type",
    "og:video:width",
    "og:video:height",
    "og:image",
    "og:site_name",
    "og:title",
    "og:description",
    "theme-color",
    "twitter:card",
    "twitter:player:stream",
    "twitter:player:stream:content_type",
  ]) {
    assert.ok(keys.includes(key), key);
  }
  const card = buildTags(embed, "https://x.com/a/status/1").find(([, key]) => key === "twitter:card");
  assert.equal(card[2], "player");
});
