import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { JSON_BODY_LIMIT } from "../dist/bodyLimit.js";
import { acceptSignedMediaUrl } from "../dist/embed/signedMediaUrl.js";
import { selectShortenLimit } from "../dist/botShorten.js";
import { shortenHandler } from "../dist/shortenHandler.js";
import { resolveCrawlerResponse } from "../dist/embed/resolveCrawler.js";
import { fixture, makeDeps, okResponse } from "./embedHelpers.mjs";

const NOW = 1_800_000_000;
const EXPIRES = NOW + 3600;
const TOKEN = "bot-token";
const POST = "https://www.instagram.com/reel/DgrW_pqBkHj/";
const REEL_FULL_URL = "https://www.instagram.com/reel/CuE2WNQs6vH/";

const videoUrl = (expiry = EXPIRES.toString(16), host = "scontent-syd2-1.cdninstagram.com") =>
  `https://${host}/o1/v/t16/f2/m86/clip.mp4?efg=abc&oe=${expiry}&oh=00_x`;

test("a cdninstagram or fbcdn https url with a future hex oe is accepted", () => {
  for (const host of ["scontent-syd2-1.cdninstagram.com", "instagram.fsyd14-1.fna.fbcdn.net"]) {
    const result = acceptSignedMediaUrl(videoUrl(undefined, host), NOW);
    assert.equal(result.ok, true, host);
    assert.equal(result.media.expiresAt, EXPIRES);
    assert.equal(result.media.url, videoUrl(undefined, host));
  }
  assert.equal(acceptSignedMediaUrl(videoUrl("6A1B2C3D".toLowerCase(), "a.cdninstagram.com"), 1_775_000_000).ok, true);
  assert.equal(acceptSignedMediaUrl(videoUrl(EXPIRES.toString(16).toUpperCase()), NOW).ok, true);
});

test("hosts that only look like instagram cdn hosts are rejected", () => {
  const spoofs = [
    "cdninstagram.com.evil.net",
    "evilcdninstagram.com",
    "cdninstagram.com",
    "fbcdn.net",
    "xfbcdn.net",
    "a.cdninstagram.com.fbcdn.net.evil.com",
    "evil.com",
    "a.cdninstagram.com.",
    "localhost",
    "127.0.0.1",
  ];
  for (const host of spoofs) assert.deepEqual(acceptSignedMediaUrl(videoUrl(undefined, host), NOW), { ok: false, reason: "host-not-allowed" }, host);
  for (const url of [
    "https://evil.com/?a.cdninstagram.com&oe=ffffffff",
    "https://evil.com/a.cdninstagram.com/x.mp4?oe=ffffffff",
    "https://a.cdninstagram.com@evil.com/x.mp4?oe=ffffffff",
    "https://evil.com#@a.cdninstagram.com/?oe=ffffffff",
  ]) assert.equal(acceptSignedMediaUrl(url, NOW).ok, false, url);
});

test("http, credentials, ports and non-url values are rejected", () => {
  assert.equal(acceptSignedMediaUrl(videoUrl().replace("https:", "http:"), NOW).reason, "not-https");
  assert.equal(acceptSignedMediaUrl(videoUrl().replace("https://", "https://user:pw@"), NOW).reason, "not-https");
  assert.equal(acceptSignedMediaUrl(videoUrl().replace(".com/", ".com:8443/"), NOW).reason, "not-https");
  assert.equal(acceptSignedMediaUrl("not a url", NOW).reason, "invalid-url");
  for (const value of [undefined, null, 5, {}, [videoUrl()]]) assert.equal(acceptSignedMediaUrl(value, NOW).reason, "not-a-string");
});

test("a missing, non-hex, repeated or oversized oe is rejected", () => {
  assert.equal(acceptSignedMediaUrl("https://a.cdninstagram.com/x.mp4", NOW).reason, "expiry-invalid");
  for (const bad of ["", "zzzz", "12345678g", "-1", "0x6a1b2c3d", "123456789ab", "1.5", "6b49d2", "006b49d2f0"]) {
    assert.equal(acceptSignedMediaUrl(videoUrl(bad), NOW).reason, "expiry-invalid", bad);
  }
  assert.equal(acceptSignedMediaUrl(`${videoUrl()}&oe=ffffffff`, NOW).reason, "expiry-invalid");
});

test("an oe that has already passed is rejected, including exactly now", () => {
  assert.equal(acceptSignedMediaUrl(videoUrl((NOW - 1).toString(16)), NOW).reason, "expired");
  assert.equal(acceptSignedMediaUrl(videoUrl(NOW.toString(16)), NOW).reason, "expired");
  assert.equal(acceptSignedMediaUrl(videoUrl((NOW + 1).toString(16)), NOW).ok, true);
});

test("a url over 2048 characters is rejected", () => {
  const long = videoUrl().replace("clip.mp4", `${"a".repeat(2100)}.mp4`);
  assert.equal(acceptSignedMediaUrl(long, NOW).reason, "too-long");
  const atLimit = videoUrl() + "&p=" + "a".repeat(2048 - videoUrl().length - 3);
  assert.equal(atLimit.length, 2048);
  assert.equal(acceptSignedMediaUrl(atLimit, NOW).ok, true);
});

const memoryStore = () => {
  const rows = new Map();
  const saves = [];
  return {
    rows,
    saves,
    deps: {
      canonicalise: async (input) => ({ ok: true, url: input }),
      findCodeByFullURL: async (url) => [...rows].find(([, row]) => row.fullURL === url)?.[0],
      createShortUrl: async (code, fullURL, media) => {
        if (rows.has(code)) return false;
        rows.set(code, { fullURL, media });
        return true;
      },
      saveMediaUrl: async (code, kind, media) => {
        saves.push(`${code}:${kind}`);
        const row = rows.get(code);
        row.media ??= {};
        if (row.media[kind] && row.media[kind].expiresAt >= media.expiresAt) return false;
        row.media[kind] = media;
        return true;
      },
      generateCode: () => `code${rows.size}`,
      nowSeconds: () => NOW,
    },
  };
};

const withShorten = async (deps, run) => {
  const noop = (req, res, next) => next();
  const app = express();
  app.use(express.json());
  app.post("/shorten", selectShortenLimit(TOKEN, noop, noop), (req, res) => shortenHandler(deps)(req, res));
  const server = app.listen(0);
  try {
    await run(async (body, authenticated = true) => {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/shorten`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(authenticated ? { "x-bot-token": TOKEN } : {}) },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    });
  } finally {
    server.close();
  }
};

const silenced = async (run) => {
  const original = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  try {
    return await run(warnings);
  } finally {
    console.warn = original;
  }
};

test("an authenticated shorten of an Instagram link stores a valid videoUrl with the record", async () => {
  const { rows, deps } = memoryStore();
  await withShorten(deps, async (post) => {
    const res = await post({ fullURL: POST, videoUrl: videoUrl() });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { url: "code0" });
  });
  assert.deepEqual(rows.get("code0").media, { video: { url: videoUrl(), expiresAt: EXPIRES } });
});

test("every rejected videoUrl still shortens normally, stores no video and logs only the reason", async () => {
  const bad = [
    videoUrl(undefined, "cdninstagram.com.evil.net"),
    videoUrl().replace("https:", "http:"),
    "https://a.cdninstagram.com/x.mp4",
    videoUrl("zzzz"),
    videoUrl((NOW - 5).toString(16)),
    videoUrl().replace("clip.mp4", `${"a".repeat(2100)}.mp4`),
    12345,
  ];
  await silenced(async (warnings) => {
    for (const value of bad) {
      const { rows, deps } = memoryStore();
      await withShorten(deps, async (post) => {
        const res = await post({ fullURL: POST, videoUrl: value });
        assert.deepEqual(res, { status: 200, body: { url: "code0" } });
      });
      assert.deepEqual(rows.get("code0").media ?? {}, {});
    }
    assert.equal(warnings.length, bad.length);
    for (const args of warnings) {
      assert.deepEqual(args.slice(0, 2), ["media url ignored", "videoUrl"]);
      assert.match(args[2], /^[a-z-]+$/);
      assert.ok(!args.join(" ").includes("cdninstagram"));
    }
  });
});

test("a videoUrl on a non-Instagram source is ignored", async () => {
  const { rows, deps } = memoryStore();
  await silenced(async (warnings) => {
    await withShorten(deps, async (post) => {
      assert.equal((await post({ fullURL: "https://x.com/i/status/20", videoUrl: videoUrl() })).status, 200);
    });
    assert.deepEqual(warnings, [["media url ignored", "videoUrl", "host-not-allowed"]]);
  });
  assert.deepEqual(rows.get("code0").media ?? {}, {});
});

test("an unauthenticated shorten never stores a videoUrl", async () => {
  const { rows, deps } = memoryStore();
  await withShorten(deps, async (post) => {
    assert.equal((await post({ fullURL: POST, videoUrl: videoUrl() }, false)).status, 200);
    assert.equal((await post({ fullURL: POST, videoUrl: videoUrl() }, false)).status, 200);
  });
  assert.deepEqual(rows.get("code0").media ?? {}, {});
  assert.deepEqual([...rows.keys()], ["code0"]);
});

test("re-shortening the same post stores a fresher videoUrl and keeps the code", async () => {
  const { rows, saves, deps } = memoryStore();
  const later = videoUrl((EXPIRES + 600).toString(16));
  const earlier = videoUrl((EXPIRES - 600).toString(16));
  await withShorten(deps, async (post) => {
    await post({ fullURL: POST });
    assert.deepEqual(rows.get("code0").media ?? {}, {});
    assert.deepEqual((await post({ fullURL: POST, videoUrl: videoUrl() })).body, { url: "code0" });
    assert.equal(rows.get("code0").media.video.expiresAt, EXPIRES);
    assert.deepEqual((await post({ fullURL: POST, videoUrl: later })).body, { url: "code0" });
    assert.equal(rows.get("code0").media.video.url, later);
    assert.deepEqual((await post({ fullURL: POST, videoUrl: earlier })).body, { url: "code0" });
    assert.equal(rows.get("code0").media.video.url, later);
  });
  assert.equal(rows.size, 1);
  assert.equal(saves.length, 3);
});

test("a failing videoUrl update does not fail the shorten", async () => {
  const { rows, deps } = memoryStore();
  rows.set("code9", { fullURL: POST });
  deps.saveMediaUrl = async () => {
    throw Object.assign(new Error("boom"), { name: "ProvisionedThroughputExceededException" });
  };
  const original = console.error;
  console.error = () => {};
  try {
    await withShorten(deps, async (post) => {
      assert.deepEqual(await post({ fullURL: POST, videoUrl: videoUrl() }), { status: 200, body: { url: "code9" } });
    });
  } finally {
    console.error = original;
  }
});

const reelWithoutVideo = () => ({
  fetch: async () => okResponse(fixture("instagram-image-embed.html")),
});

const crawlerWith = (link, overrides = {}) =>
  makeDeps({
    loadLink: async () => ({ fullURL: REEL_FULL_URL, ...link }),
    ...reelWithoutVideo(),
    ...overrides,
  });

test("a stored videoUrl turns an embed without video into a pure video embed", async () => {
  const { deps } = crawlerWith({ videoUrl: videoUrl() });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.ok(response.html.includes(`<meta property="og:video" content="${videoUrl().replace(/&/g, "&amp;")}">`));
  assert.match(response.html, /<meta property="og:video:type" content="video\/mp4">/);
  assert.match(response.html, /<meta name="twitter:player:stream" content="https:/);
  assert.match(response.html, /<meta property="og:image" content="https:\/\/instagram\.fsyd14-1\.fna\.fbcdn\.net/);
  assert.match(response.html, /<title><\/title>/);
  assert.ok(!response.html.includes("og:title"));
  assert.equal(response.mediaUrl, videoUrl());
});

test("the embed's own video_url wins over the stored videoUrl", async () => {
  const { deps } = makeDeps({ loadLink: async () => ({ fullURL: REEL_FULL_URL, videoUrl: videoUrl() }) });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.ok(!response.html.includes("clip.mp4"));
  assert.match(response.html, /og:video" content="https:\/\/[^"]+\.mp4/);
});

test("after oe the stored videoUrl is ignored and the card path is served", async () => {
  const expired = videoUrl((NOW + 30).toString(16));
  const { deps } = crawlerWith({ videoUrl: expired }, { nowMs: () => (NOW + 30) * 1000 });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.ok(!response.html.includes("og:video"));
  assert.match(response.html, /twitter:card" content="summary_large_image"/);
  assert.match(response.html, /og:title/);
});

test("a cached embed never pins the stored videoUrl past oe", async () => {
  const oe = NOW + 120;
  const stored = videoUrl(oe.toString(16));
  let nowSeconds = NOW;
  const { deps, calls } = crawlerWith({ videoUrl: stored }, { nowMs: () => nowSeconds * 1000 });
  const first = await resolveCrawlerResponse("abc", deps);
  assert.ok(first.html.includes("og:video"));
  assert.equal(calls.saved.length, 1);
  assert.equal(calls.saved[0].embed.video, undefined);

  const cachedLoad = async () => ({
    fullURL: REEL_FULL_URL,
    videoUrl: stored,
    embed: calls.saved[0].embed,
    embedExpiresAt: calls.saved[0].expiresAt,
  });
  deps.loadLink = cachedLoad;
  nowSeconds = oe - 1;
  assert.ok((await resolveCrawlerResponse("abc", deps)).html.includes("og:video"));
  nowSeconds = oe;
  const after = await resolveCrawlerResponse("abc", deps);
  assert.ok(calls.saved[0].expiresAt > oe);
  assert.ok(!after.html.includes("og:video"));
  assert.equal(calls.saved.length, 1);
});

test("a fresh videoUrl from a re-shorten shows through a still-cached card", async () => {
  const { deps, calls } = crawlerWith({
    videoUrl: videoUrl(),
    embed: { platform: "instagram", title: "@cached", description: "", image: "https://scontent.cdninstagram.com/a.jpg" },
    embedExpiresAt: NOW + 600,
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.ok(response.html.includes("og:video"));
  assert.equal(calls.fetch.length, 0);
});

test("a stored videoUrl without an image or off Instagram changes nothing, and on a failed embed it alone makes the card", async () => {
  const noImage = crawlerWith({
    videoUrl: videoUrl(),
    embed: { platform: "instagram", title: "@x", description: "" },
    embedExpiresAt: NOW + 600,
  });
  const noImageHtml = (await resolveCrawlerResponse("abc", noImage.deps)).html;
  assert.match(noImageHtml, /og:title/);
  assert.ok(!noImageHtml.includes("og:image"));

  const failed = crawlerWith({ videoUrl: videoUrl() }, { fetch: async () => okResponse("<html>Log in</html>") });
  const failedResponse = await resolveCrawlerResponse("abc", failed.deps);
  assert.equal(failedResponse.kind, "html");
  assert.equal(failedResponse.mediaUrl, videoUrl());

  const x = makeDeps({
    loadLink: async () => ({
      fullURL: "https://x.com/i/status/20",
      videoUrl: videoUrl(),
      embed: { platform: "x", title: "t", description: "", image: "https://pbs.twimg.com/a.jpg" },
      embedExpiresAt: NOW + 600,
    }),
  });
  assert.ok(!(await resolveCrawlerResponse("abc", x.deps)).html.includes("clip.mp4"));
});

test("a tampered stored videoUrl with a foreign host is never rendered", async () => {
  const { deps } = crawlerWith({ videoUrl: videoUrl(undefined, "cdninstagram.com.evil.net") });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.ok(!response.html.includes("evil.net"));
  assert.ok(!response.html.includes("og:video"));
});

const imageUrl = (expiry = EXPIRES.toString(16), host = "scontent-syd2-1.cdninstagram.com") =>
  `https://${host}/v/t51/thumb.jpg?stp=dst-jpg&oe=${expiry}&oh=00_y`;

test("imageUrl follows the same host, scheme, length and oe rules as videoUrl", () => {
  assert.equal(acceptSignedMediaUrl(imageUrl(), NOW).ok, true);
  assert.equal(acceptSignedMediaUrl(imageUrl(undefined, "x.fbcdn.net"), NOW).ok, true);
  assert.equal(acceptSignedMediaUrl(imageUrl(undefined, "cdninstagram.com.evil.net"), NOW).reason, "host-not-allowed");
  assert.equal(acceptSignedMediaUrl(imageUrl().replace("https:", "http:"), NOW).reason, "not-https");
  assert.equal(acceptSignedMediaUrl("https://a.cdninstagram.com/t.jpg", NOW).reason, "expiry-invalid");
  assert.equal(acceptSignedMediaUrl(imageUrl("nothex"), NOW).reason, "expiry-invalid");
  assert.equal(acceptSignedMediaUrl(imageUrl((NOW - 1).toString(16)), NOW).reason, "expired");
  assert.equal(acceptSignedMediaUrl(imageUrl().replace("thumb.jpg", `${"a".repeat(2100)}.jpg`), NOW).reason, "too-long");
});

test("videoUrl and imageUrl are accepted or ignored independently", async () => {
  await silenced(async (warnings) => {
    const both = memoryStore();
    await withShorten(both.deps, async (post) => {
      assert.equal((await post({ fullURL: POST, videoUrl: videoUrl(), imageUrl: imageUrl() })).status, 200);
    });
    assert.deepEqual(both.rows.get("code0").media, {
      video: { url: videoUrl(), expiresAt: EXPIRES },
      image: { url: imageUrl(), expiresAt: EXPIRES },
    });

    const badImage = memoryStore();
    await withShorten(badImage.deps, async (post) => {
      await post({ fullURL: POST, videoUrl: videoUrl(), imageUrl: imageUrl(undefined, "cdninstagram.com.evil.net") });
    });
    assert.deepEqual(Object.keys(badImage.rows.get("code0").media), ["video"]);

    const badVideo = memoryStore();
    await withShorten(badVideo.deps, async (post) => {
      await post({ fullURL: POST, videoUrl: "http://a.cdninstagram.com/x.mp4?oe=ffffffff", imageUrl: imageUrl() });
    });
    assert.deepEqual(Object.keys(badVideo.rows.get("code0").media), ["image"]);
    assert.deepEqual(warnings, [
      ["media url ignored", "imageUrl", "host-not-allowed"],
      ["media url ignored", "videoUrl", "not-https"],
    ]);
  });
});

test("imageUrl is ignored for non-Instagram sources and unauthenticated requests", async () => {
  const { rows, deps } = memoryStore();
  await silenced(async (warnings) => {
    await withShorten(deps, async (post) => {
      await post({ fullURL: "https://x.com/i/status/20", imageUrl: imageUrl() });
      await post({ fullURL: POST, imageUrl: imageUrl() }, false);
    });
    assert.deepEqual(warnings, [["media url ignored", "imageUrl", "host-not-allowed"]]);
  });
  assert.deepEqual(rows.get("code0").media ?? {}, {});
  assert.deepEqual(rows.get("code1").media ?? {}, {});
});

test("re-shortening updates imageUrl only when the expiry is later", async () => {
  const { rows, deps } = memoryStore();
  const later = imageUrl((EXPIRES + 600).toString(16));
  await withShorten(deps, async (post) => {
    await post({ fullURL: POST, imageUrl: imageUrl() });
    await post({ fullURL: POST, imageUrl: later });
    await post({ fullURL: POST, imageUrl: imageUrl((EXPIRES - 600).toString(16)) });
  });
  assert.equal(rows.get("code0").media.image.url, later);
  assert.equal(rows.size, 1);
});

const videoOnlyEmbed = () => {
  const context = {
    gql_data: {
      shortcode_media: {
        is_video: true,
        video_url: "https://scontent.cdninstagram.com/o1/v/own.mp4?oe=ffffffff",
        dimensions: { width: 640, height: 1136 },
        owner: { username: "someone" },
        edge_media_to_caption: { edges: [] },
      },
    },
  };
  return `<script>{"contextJSON":${JSON.stringify(JSON.stringify(context))}}</script>`;
};

test("a video embed with no thumbnail becomes a pure video embed through the stored imageUrl", async () => {
  const { deps, calls } = makeDeps({
    loadLink: async () => ({ fullURL: REEL_FULL_URL, imageUrl: imageUrl() }),
    fetch: async () => okResponse(videoOnlyEmbed()),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.match(response.html, /<meta property="og:video" content="https:\/\/scontent\.cdninstagram\.com\/o1\/v\/own\.mp4/);
  assert.ok(response.html.includes(`<meta property="og:image" content="${imageUrl().replace(/&/g, "&amp;")}">`));
  assert.match(response.html, /<title><\/title>/);
  assert.ok(!response.html.includes("og:title"));
  assert.equal(calls.saved[0].embed.image, undefined);
});

test("a stored videoUrl plus imageUrl rescues a reel whose embed has neither", async () => {
  const embedWithNeither = { platform: "instagram", title: "@x", description: "d" };
  const { deps } = makeDeps({
    loadLink: async () => ({ fullURL: REEL_FULL_URL, videoUrl: videoUrl(), imageUrl: imageUrl(), embed: embedWithNeither, embedExpiresAt: NOW + 600 }),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.ok(response.html.includes("og:video"));
  assert.ok(response.html.includes("og:image"));
  assert.ok(!response.html.includes("og:title"));
});

test("the embed's own image wins over the stored imageUrl", async () => {
  const { deps } = crawlerWith({ imageUrl: imageUrl() });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.ok(!response.html.includes("thumb.jpg"));
  assert.match(response.html, /og:image" content="https:\/\/instagram\.fsyd14-1\.fna\.fbcdn\.net/);
});

test("after oe the stored imageUrl is ignored and a cached embed never pins it", async () => {
  const oe = NOW + 120;
  let nowSeconds = NOW;
  const cached = { platform: "instagram", title: "@x", description: "", video: { url: "https://a.cdninstagram.com/v.mp4?oe=ffffffff", width: 1, height: 1 } };
  const { deps } = makeDeps({
    loadLink: async () => ({ fullURL: REEL_FULL_URL, imageUrl: imageUrl(oe.toString(16)), embed: cached, embedExpiresAt: NOW + 6 * 3600 }),
    nowMs: () => nowSeconds * 1000,
  });
  assert.ok((await resolveCrawlerResponse("abc", deps)).html.includes("thumb.jpg"));
  nowSeconds = oe;
  const after = await resolveCrawlerResponse("abc", deps);
  assert.ok(!after.html.includes("thumb.jpg"));
  assert.match(after.html, /og:title/);
});

test("a tampered stored imageUrl with a foreign host is never rendered", async () => {
  const { deps } = makeDeps({
    loadLink: async () => ({ fullURL: REEL_FULL_URL, imageUrl: imageUrl(undefined, "cdninstagram.com.evil.net") }),
    fetch: async () => okResponse(videoOnlyEmbed()),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.ok(!response.html.includes("evil.net"));
  assert.ok(!response.html.includes("og:image"));
});

test("an oe more than 90 days ahead is rejected, one inside the horizon is accepted", () => {
  const horizon = 90 * 24 * 60 * 60;
  assert.equal(acceptSignedMediaUrl(videoUrl((NOW + horizon).toString(16)), NOW).ok, true);
  assert.equal(acceptSignedMediaUrl(videoUrl((NOW + horizon + 1).toString(16)), NOW).reason, "expiry-too-far");
  assert.equal(acceptSignedMediaUrl(videoUrl("ffffffff"), NOW).reason, "expiry-too-far");
  assert.equal(acceptSignedMediaUrl(imageUrl((NOW + horizon + 1).toString(16)), NOW).reason, "expiry-too-far");
});

test("hostnames with empty labels are rejected", () => {
  for (const url of [
    "https://evil.com%2E.cdninstagram.com/x.mp4?oe=6b49d2f0",
    "https://evil.com..cdninstagram.com/x.mp4?oe=6b49d2f0",
    "https://.a.cdninstagram.com/x.mp4?oe=6b49d2f0",
    "https://a..fbcdn.net/x.mp4?oe=6b49d2f0",
    "https://a.cdninstagram.com./x.mp4?oe=6b49d2f0",
  ]) assert.equal(acceptSignedMediaUrl(url, NOW).ok, false, url);
});

test("the json body limit holds two 2048 character urls plus fullURL but still rejects oversized bodies", async () => {
  const app = express();
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.post("/", (req, res) => res.sendStatus(200));
  const server = app.listen(0);
  const send = (body) =>
    fetch(`http://127.0.0.1:${server.address().port}/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.equal((await send({ fullURL: POST, videoUrl: "a".repeat(2048), imageUrl: "a".repeat(2048), videoWidth: 4096, videoHeight: 4096 })).status, 200);
    assert.equal((await send({ fullURL: "a".repeat(9000) })).status, 413);
  } finally {
    server.close();
  }
});

const sized = (extra) => ({ fullURL: POST, videoUrl: videoUrl(), ...extra });

test("videoWidth and videoHeight are stored with the video only when both are integers 1 to 4096", async () => {
  const cases = [
    [{ videoWidth: 720, videoHeight: 1280 }, { width: 720, height: 1280 }],
    [{ videoWidth: 1, videoHeight: 4096 }, { width: 1, height: 4096 }],
    [{ videoWidth: 720 }, {}],
    [{ videoHeight: 1280 }, {}],
    [{ videoWidth: 0, videoHeight: 1280 }, {}],
    [{ videoWidth: 720, videoHeight: 4097 }, {}],
    [{ videoWidth: 720.5, videoHeight: 1280 }, {}],
    [{ videoWidth: "720", videoHeight: 1280 }, {}],
    [{ videoWidth: -3, videoHeight: -4 }, {}],
    [{ videoWidth: null, videoHeight: 1280 }, {}],
  ];
  for (const [extra, expected] of cases) {
    const { rows, deps } = memoryStore();
    await withShorten(deps, async (post) => {
      assert.equal((await post(sized(extra))).status, 200);
    });
    assert.deepEqual(rows.get("code0").media.video, { url: videoUrl(), expiresAt: EXPIRES, ...expected }, JSON.stringify(extra));
  }
});

test("dimensions without an accepted videoUrl, or from unauthenticated callers, are never stored", async () => {
  const { rows, deps } = memoryStore();
  await silenced(async () => {
    await withShorten(deps, async (post) => {
      await post({ fullURL: POST, videoWidth: 720, videoHeight: 1280 });
      await post(sized({ videoWidth: 720, videoHeight: 1280 }), false);
      await post({ ...sized({ videoWidth: 720, videoHeight: 1280 }), fullURL: "https://x.com/i/status/20" });
    });
  });
  for (const row of rows.values()) assert.deepEqual(row.media ?? {}, {});
});

test("re-shortening passes the new dimensions to the same update as the video", async () => {
  const { rows, deps } = memoryStore();
  const later = videoUrl((EXPIRES + 600).toString(16));
  await withShorten(deps, async (post) => {
    await post(sized({ videoWidth: 720, videoHeight: 1280 }));
    await post({ fullURL: POST, videoUrl: later, videoWidth: 1080, videoHeight: 1920 });
  });
  assert.deepEqual(rows.get("code0").media.video, { url: later, expiresAt: EXPIRES + 600, width: 1080, height: 1920 });
});

test("stored dimensions size the stored video and fall back to 720x1280 when absent or invalid", async () => {
  const render = async (extra) => {
    const { deps } = crawlerWith({ videoUrl: videoUrl(), ...extra });
    return (await resolveCrawlerResponse("abc", deps)).html;
  };
  const sizedHtml = await render({ videoWidth: 1080, videoHeight: 1920 });
  assert.match(sizedHtml, /og:video:width" content="1080"/);
  assert.match(sizedHtml, /og:video:height" content="1920"/);
  for (const extra of [{}, { videoWidth: 1080 }, { videoWidth: 9999, videoHeight: 1920 }, { videoWidth: "1080", videoHeight: 1920 }]) {
    const html = await render(extra);
    assert.match(html, /og:video:width" content="720"/);
    assert.match(html, /og:video:height" content="1280"/);
  }
});

test("only authenticated X posts accept direct twimg MP4 and thumbnail URLs", async () => {
  const { rows, deps } = memoryStore();
  const direct = "https://video.twimg.com/ext_tw_video/123/pu/vid/720x1000/clip.mp4";
  const thumb = "https://pbs.twimg.com/ext_tw_video_thumb/123/pu/img/clip.jpg";
  await withShorten(deps, async (post) => {
    await post({ fullURL: "https://x.com/i/status/20", videoUrl: direct, imageUrl: thumb, videoWidth: 720, videoHeight: 1000, xTitle: "Suraj (@surajdobar)", xDescription: "☠️" });
    await post({ fullURL: "https://x.com/i/status/21", videoUrl: direct }, false);
    await post({ fullURL: "https://x.com/i/status/22", videoUrl: direct.replace("video.twimg.com", "video.twimg.com.evil.test") });
    await post({ fullURL: POST, videoUrl: direct });
  });
  assert.equal(rows.get("code0").media.video.url, direct);
  assert.equal(rows.get("code0").media.image.url, thumb);
  assert.equal(rows.get("code0").media.video.width, 720);
  assert.equal(rows.get("code0").media.video.xTitle, "Suraj (@surajdobar)");
  assert.equal(rows.get("code0").media.video.xDescription, "☠️");
  for (const code of ["code1", "code2", "code3"]) assert.deepEqual(rows.get(code).media ?? {}, {});
});
