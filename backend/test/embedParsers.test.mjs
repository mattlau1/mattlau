import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInstagramEmbedHtml } from "../dist/embed/instagram.js";
import { parseTweetJson, syndicationToken } from "../dist/embed/x.js";
import { parseTikTokHtml } from "../dist/embed/tiktok.js";
import { buildTags } from "../dist/embed/renderPage.js";
import { fixture } from "./embedHelpers.mjs";
import { adversarialInputs } from "./instagramAdversarial.mjs";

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

test("Instagram parser reads an image post whose embed page has no contextJSON", () => {
  const embed = parseInstagramEmbedHtml(fixture("instagram-image-embed.html"));
  assert.equal(embed.platform, "instagram");
  assert.equal(embed.title, "@world_record_egg");
  assert.match(embed.description, /^Let’s set a world record together/);
  assert.match(embed.description, /#LikeTheEgg #EggSoldiers #EggGang$/);
  assert.doesNotMatch(embed.description, /[<>]|&amp;/);
  assert.match(embed.image, /^https:\/\/[^/]+\.fbcdn\.net\/v\/[^&]+\.jpg\?(?:[^&;]+&)+[^&;]+$/);
  assert.equal(embed.video, undefined);
});

const ADVERSARIAL_IMAGE = "https://scontent.cdninstagram.com/v/a.jpg?a=1&b=2";

test("Instagram parser handles 1 MiB of unclosed markup", () => {
  for (const name of ["rawAngleBracketsInCaption", "unclosedCaptions"]) {
    assert.deepEqual(
      parseInstagramEmbedHtml(adversarialInputs[name]),
      { platform: "instagram", title: "@someone", description: "", image: ADVERSARIAL_IMAGE },
      name
    );
  }
  assert.deepEqual(
    parseInstagramEmbedHtml(adversarialInputs.rawAngleBracketsInCappedCaption),
    { platform: "instagram", title: "@someone", description: "<".repeat(279) + "…", image: ADVERSARIAL_IMAGE }
  );
  assert.equal(parseInstagramEmbedHtml(adversarialInputs.unclosedImageTags), undefined);
  assert.equal(parseInstagramEmbedHtml(adversarialInputs.unclosedUsernameLinks), undefined);
});

test("Instagram parser returns nothing for a login or error page", () => {
  assert.equal(parseInstagramEmbedHtml("<html><body>Log in to Instagram</body></html>"), undefined);
  assert.equal(parseInstagramEmbedHtml('"contextJSON":"not json"'), undefined);
  assert.equal(parseInstagramEmbedHtml('"contextJSON":null<img class="EmbeddedMediaImage" src="https://evil.example/a.jpg" />'), undefined);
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

test("TikTok parser reads the crawler card of a real video", () => {
  const embed = parseTikTokHtml(fixture("tiktok-crawler-page.html"), "7231338487075638570", "tiktok");
  assert.equal(embed.title, "TikTok (@tiktok)");
  assert.equal(embed.description, "Watch the full video now! TikTok");
  assert.equal(embed.video, undefined);
  assert.match(embed.image, /^https:\/\/[^/]+\.tiktokcdn\.com\/.+\.jpeg\?.*&.*x-signature=/);
});

test("TikTok parser rejects another video, the generic page and a challenge page", () => {
  assert.equal(parseTikTokHtml(fixture("tiktok-crawler-page.html"), "999", "tiktok"), undefined);
  assert.equal(parseTikTokHtml(fixture("tiktok-generic-page.html"), "6944008020592463109", "khaby.lame"), undefined);
  assert.equal(parseTikTokHtml("<html><body>Please wait...</body></html>", "1"), undefined);
});

test("X parser reads a real video tweet from NASA", () => {
  const embed = parseTweetJson(fixture("x-nasa-video-tweet.json"));
  assert.equal(embed.title, "NASA (@NASA)");
  assert.deepEqual([embed.video.width, embed.video.height], [1280, 720]);
  assert.match(embed.video.url, /^https:\/\/video\.twimg\.com\/.+\.mp4$/);
  assert.match(embed.image, /^https:\/\/pbs\.twimg\.com\//);
});

test("X parser decodes HTML entities in a real photo tweet", () => {
  const embed = parseTweetJson(fixture("x-webb-photo-tweet.json"));
  assert.equal(embed.title, "NASA Webb Telescope (@NASAWebb)");
  assert.match(embed.description, /deepest & sharpest/);
  assert.ok(!embed.description.includes("&amp;"));
  assert.match(embed.image, /^https:\/\/pbs\.twimg\.com\/media\//);
});

test("the syndication token matches the one X's own embed script derives", () => {
  assert.equal(syndicationToken("1585841080431321088"), ((1585841080431321088 / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, ""));
  assert.ok(/^[a-z0-9]+$/.test(syndicationToken("791691872846680065")));
});

test("video embeds put the real poster in twitter:image, never a placeholder", () => {
  const embed = parseTweetJson(fixture("x-nasa-video-tweet.json"));
  const image = buildTags(embed, "https://x.com/a/status/1").find(([, key]) => key === "twitter:image");
  assert.equal(image[2], embed.image);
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
