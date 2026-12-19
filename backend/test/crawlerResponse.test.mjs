import { test } from "node:test";
import assert from "node:assert/strict";
import { syndicationToken } from "../dist/embed/x.js";
import { resolveCrawlerResponse, EMBED_TTL_SECONDS, FAILED_EMBED_TTL_SECONDS } from "../dist/embed/resolveCrawler.js";
import { fixture, makeDeps, okResponse, streamOf } from "./embedHelpers.mjs";

const IG_FULL_URL = "https://www.instagram.com/reel/CuE2WNQs6vH/";

test("an Instagram link is fetched from the fixed embed URL and served as tags", async () => {
  const { deps, calls } = makeDeps();
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.match(response.html, /<meta property="og:video" content="https:\/\/[^"]+\.mp4"/);
  assert.equal(calls.fetch.length, 1);
  assert.equal(calls.fetch[0].url, "https://www.instagram.com/p/CuE2WNQs6vH/embed/captioned/");
  assert.equal(calls.fetch[0].init.redirect, "manual");
  assert.equal(calls.fetch[0].init.headers["User-Agent"], "facebookexternalhit/1.1");
  assert.ok(calls.fetch[0].init.signal instanceof AbortSignal);
  assert.equal(calls.saved.length, 1);
  assert.equal(calls.saved[0].expiresAt, 1_800_000_000 + EMBED_TTL_SECONDS);
});

test("an X link is fetched from the syndication host by tweet id only", async () => {
  const { deps, calls } = makeDeps({
    loadLink: async () => ({ fullURL: "https://x.com/elonmusk/status/1585341984679469056?s=20" }),
    fetch: async (url, init) => {
      calls.fetch.push({ url, init });
      return okResponse(fixture("x-video-tweet.json"));
    },
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.equal(calls.fetch[0].url, `https://cdn.syndication.twimg.com/tweet-result?id=1585341984679469056&token=${syndicationToken("1585341984679469056")}`);
  assert.match(response.html, /twitter:card" content="player"/);
});

test("a TikTok link gives an image card", async () => {
  const { deps, calls } = makeDeps({
    loadLink: async () => ({ fullURL: "https://www.tiktok.com/@tiktok/video/7231338487075638570" }),
    fetch: async (url, init) => {
      calls.fetch.push({ url, init });
      return okResponse(fixture("tiktok-crawler-page.html"));
    },
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.equal(calls.fetch[0].url, "https://www.tiktok.com/@tiktok/video/7231338487075638570");
  assert.match(response.html, /twitter:card" content="summary_large_image"/);
  assert.ok(!response.html.includes("og:video"));
  assert.equal(calls.fetch[0].init.headers["User-Agent"], "facebookexternalhit/1.1");
});

test("a fresh cached embed is served without fetching or spending budget", async () => {
  const { deps, calls } = makeDeps({
    loadLink: async () => ({
      fullURL: IG_FULL_URL,
      embed: { platform: "instagram", title: "@cached", description: "", image: "https://scontent.cdninstagram.com/a.jpg" },
      embedExpiresAt: 1_800_000_000 + 60,
    }),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.match(response.html, /@cached/);
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.budget, 0);
});

test("an expired cache entry is refetched", async () => {
  const { deps, calls } = makeDeps({
    loadLink: async () => ({ fullURL: IG_FULL_URL, embed: null, embedExpiresAt: 1_800_000_000 - 1 }),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.equal(calls.fetch.length, 1);
});

test("a cached failure redirects without fetching", async () => {
  const { deps, calls } = makeDeps({
    loadLink: async () => ({ fullURL: IG_FULL_URL, embed: null, embedExpiresAt: 1_800_000_000 + 60 }),
  });
  assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: IG_FULL_URL });
  assert.equal(calls.fetch.length, 0);
});

test("when the daily cap is reached the response is a plain redirect and nothing is fetched", async () => {
  const { deps, calls } = makeDeps({ consumeFetchBudget: async () => false });
  assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: IG_FULL_URL });
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.saved.length, 0);
});

test("a fetch error redirects and remembers the failure briefly", async () => {
  const { deps, calls } = makeDeps({
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: IG_FULL_URL });
  assert.equal(calls.saved.length, 1);
  assert.equal(calls.saved[0].embed, null);
});

test("a fetch that outlives the timeout redirects", async () => {
  const { deps } = makeDeps({
    timeoutMs: 20,
    fetch: (url, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => reject(init.signal.reason));
      }),
  });
  assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: IG_FULL_URL });
});

test("a redirect, error status, unparseable body or oversize body redirects and caches the failure", async () => {
  const bad = [
    async () => ({ status: 302, body: streamOf("") }),
    async () => ({ status: 429, body: streamOf("x") }),
    async () => okResponse("<html>Log in</html>"),
    async () => ({ status: 200, body: streamOf("a".repeat(1024 * 1024 + 1), 65536) }),
  ];
  for (const fetchBad of bad) {
    const { deps, calls } = makeDeps({ fetch: fetchBad });
    assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: IG_FULL_URL });
    assert.equal(calls.saved.length, 1);
    assert.equal(calls.saved[0].embed, null);
    assert.equal(calls.saved[0].expiresAt, 1_800_000_000 + FAILED_EMBED_TTL_SECONDS);
  }
});

test("an oversize body is cancelled before it is fully read", async () => {
  let pulls = 0;
  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      controller.enqueue(new Uint8Array(256 * 1024));
    },
  });
  const { deps } = makeDeps({ fetch: async () => ({ status: 200, body }) });
  await resolveCrawlerResponse("abc", deps);
  assert.ok(pulls <= 8, `read ${pulls} chunks`);
});

test("unknown platforms, lookalike hosts and Reddit redirect without fetching", async () => {
  for (const fullURL of [
    "https://example.com/a",
    "https://www.reddit.com/r/x/comments/abc/title/",
    "https://instagram.com.evil.com/p/CuE2WNQs6vH/",
    "https://vm.tiktok.com/ZMabc123/",
  ]) {
    const { deps, calls } = makeDeps({ loadLink: async () => ({ fullURL }) });
    assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: fullURL });
    assert.equal(calls.fetch.length, 0);
    assert.equal(calls.budget, 0);
  }
});

test("an unknown code redirects to the site", async () => {
  const { deps } = makeDeps({ loadLink: async () => undefined });
  assert.deepEqual(await resolveCrawlerResponse("nope", deps), { kind: "redirect", url: undefined });
});

test("a failing cache write still serves the fetched page instead of redirecting", async () => {
  const { deps } = makeDeps({
    saveEmbed: async () => {
      throw new Error("dynamo down");
    },
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.match(response.html, /<meta property="og:video" content="https:\/\/[^"]+\.mp4"/);
});

test("an Instagram video page carries only the media tags", async () => {
  const { deps } = makeDeps();
  const response = await resolveCrawlerResponse("abc", deps);
  const head = response.html.slice(0, response.html.indexOf("</head>"));
  for (const absent of ["og:title", "og:description", "og:site_name", "twitter:title", "twitter:description", "theme-color"]) {
    assert.ok(!head.includes(`"${absent}"`), absent);
  }
  assert.match(head, /<title><\/title>/);
  for (const present of ["og:type", "twitter:card", "og:video", "og:video:url", "og:video:secure_url", "og:video:type", "og:video:width", "og:video:height", "twitter:player:stream", "og:image"]) {
    assert.ok(head.includes(`"${present}"`), present);
  }
});

test("an Instagram post without an mp4 keeps the caption card", async () => {
  const { deps } = makeDeps({
    fetch: async () => okResponse(fixture("instagram-image-embed.html")),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  for (const present of ["og:title", "og:site_name", "theme-color", "og:image"]) {
    assert.ok(response.html.includes(`"${present}"`), present);
  }
});

test("YouTube title comes from oembed and falls back to empty", async () => {
  const { fetchYouTube } = await import("../dist/embed/youtube.js");
  const ok = async (url) => {
    assert.match(url, /^https:\/\/www\.youtube\.com\/oembed\?url=/);
    return { status: 200, body: new Response('{"title":"Hello"}').body };
  };
  assert.equal((await fetchYouTube("dQw4w9WgXcQ", { fetch: ok, timeoutMs: 1000, headers: {} })).title, "Hello");
  const bad = async () => ({ status: 500, body: null });
  assert.equal((await fetchYouTube("dQw4w9WgXcQ", { fetch: bad, timeoutMs: 1000, headers: {} })).title, "");
});

test("an Instagram video without a poster image falls back to the caption card", async () => {
  const { renderEmbedPage } = await import("../dist/embed/renderPage.js");
  const html = renderEmbedPage(
    { platform: "instagram", title: "t", description: "d", video: { url: "https://scontent.cdninstagram.com/v/v.mp4", width: 1, height: 1 } },
    IG_FULL_URL
  );
  assert.ok(html.includes('"og:title"'));
  assert.ok(html.includes('"og:video"'));
});

const BOT_VIDEO = `https://scontent-syd2-1.cdninstagram.com/o1/v/t2/f2/m86/clip.mp4?oe=${(1_800_000_000 + 3_600).toString(16).toUpperCase()}&_nc_sid=1`;

test("bot media renders a video card when the Instagram embed page fails", async () => {
  const { deps } = makeDeps({
    loadLink: async () => ({ fullURL: IG_FULL_URL, videoUrl: BOT_VIDEO, videoWidth: 720, videoHeight: 1280 }),
    fetch: async () => ({ ok: false, status: 404, headers: new Headers(), body: null }),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.equal(response.mediaUrl, BOT_VIDEO);
  assert.match(response.html, /<meta property="og:video" content="https:\/\/scontent-syd2-1\.cdninstagram\.com\//);
  assert.match(response.html, /Instagram/);
});

test("bot media renders a video card from a cached failure and when the fetch budget is spent", async () => {
  for (const overrides of [
    { loadLink: async () => ({ fullURL: IG_FULL_URL, embed: null, embedExpiresAt: 1_800_000_000 + 60, videoUrl: BOT_VIDEO }) },
    { loadLink: async () => ({ fullURL: IG_FULL_URL, videoUrl: BOT_VIDEO }), consumeFetchBudget: async () => false },
  ]) {
    const { deps } = makeDeps(overrides);
    const response = await resolveCrawlerResponse("abc", deps);
    assert.equal(response.kind, "html");
    assert.equal(response.mediaUrl, BOT_VIDEO);
  }
});

test("a failed embed page without usable bot media still redirects", async () => {
  const { deps } = makeDeps({
    loadLink: async () => ({ fullURL: IG_FULL_URL, videoUrl: "https://evil.example/clip.mp4?oe=7B3A1C00" }),
    fetch: async () => ({ ok: false, status: 404, headers: new Headers(), body: null }),
  });
  assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: IG_FULL_URL });
});

test("a stale poll without fullURL never replaces the newer observation and the later media is served", async () => {
  const T0 = 1_800_000_000_000;
  const pendingRow = { fullURL: IG_FULL_URL, mediaPendingUntil: T0 + 10_000 };
  const staleRow = { reservedAt: T0 - 1000 };
  const mediaRow = { fullURL: IG_FULL_URL, videoUrl: `https://scontent-syd2-1.cdninstagram.com/o1/v/t16/f2/m86/clip.mp4?efg=abc&oe=${(Math.floor(T0 / 1000) + 3600).toString(16)}&oh=00_x`, videoWidth: 720, videoHeight: 1280 };
  const reads = [pendingRow, staleRow, staleRow, mediaRow];
  const consistency = [];
  let clock = T0;
  const { deps } = makeDeps({
    loadLink: async (code, options) => {
      consistency.push(options.consistent);
      return reads[Math.min(consistency.length - 1, reads.length - 1)];
    },
    sleep: async (ms) => {
      clock += ms;
    },
    nowMs: () => clock,
    fetch: async () => okResponse(fixture("instagram-image-embed.html")),
  });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.deepEqual(consistency, [true, false, false, false]);
  assert.equal(response.kind, "html");
  assert.equal(response.fullURL, IG_FULL_URL);
  assert.notEqual(response.pending, true);
  assert.match(response.html, /og:video/);
});

test("X video metadata rescues a cached syndication failure", async () => {
  const videoUrl = "https://video.twimg.com/ext_tw_video/123/pu/vid/720x1000/clip.mp4";
  const { deps } = makeDeps({ loadLink: async () => ({ fullURL: "https://x.com/i/status/2133903395224424572", embed: null, embedExpiresAt: 1_800_000_100, videoUrl, videoWidth: 720, videoHeight: 1000 }) });
  const response = await resolveCrawlerResponse("abc", deps);
  assert.equal(response.kind, "html");
  assert.match(response.html, /og:video:width" content="720"/);
  assert.equal(response.mediaUrl, videoUrl);
});
