import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import express from "express";
import { canonicaliseUrl, canonicalOutcome } from "../dist/canonicalUrl.js";
import { resolveInstagramShare } from "../dist/resolveShare.js";
import { stripTrackingParams } from "../dist/trackingParams.js";
import { shortenHandler, REJECTION_MESSAGES } from "../dist/shortenHandler.js";

const vectors = JSON.parse(readFileSync(new URL("./fixtures/url-forms.json", import.meta.url), "utf8"));
const POST = "https://www.instagram.com/p/DDwv5NgM0XU/";
const SHARE_LOCATION = "https://www.instagram.com/p/DDwv5NgM0XU/?igsh=ZGUzMzM3NWJiOQ%3D%3D";

const redirect = (status, location) => async () =>
  new Response(null, { status, headers: location ? { location } : {} });

const resolvingTo = (location, status = 302) => (share) =>
  resolveInstagramShare(share, { fetch: redirect(status, location) });

test("every URL form vector maps to its expected canonical string", async () => {
  assert.ok(vectors.length >= 70);
  for (const { input, expected } of vectors) {
    const result = await canonicaliseUrl(input, resolvingTo(SHARE_LOCATION));
    if (expected === "reject") assert.equal(result.ok, false, input);
    else if (expected === "resolve") assert.deepEqual(result, { ok: true, url: POST }, input);
    else assert.deepEqual(result, { ok: true, url: expected }, input);
  }
});

test("share links are never stored under their share code", async () => {
  for (const input of [
    "https://www.instagram.com/share/p/BAKO-f_Mje",
    "https://www.instagram.com/share/reel/ABCDEFGH",
    "https://instagram.com/share/BAKO-f_Mje",
  ]) assert.equal(canonicalOutcome(input).type, "share", input);
});

const shareOf = (kind, code) => ({ kind, code });

test("share resolution takes only the post code from a valid Location", async () => {
  assert.equal(await resolveInstagramShare(shareOf("p", "BAKO-f_Mje"), { fetch: redirect(302, SHARE_LOCATION) }), POST);
  assert.equal(
    await resolveInstagramShare(shareOf(undefined, "BAKO-f_Mje"), {
      fetch: redirect(301, "https://instagram.com/reel/AbCdEfGhIjK/?igsh=x"),
    }),
    "https://www.instagram.com/reel/AbCdEfGhIjK/"
  );
});

test("share resolution makes one cookieless manual-redirect GET to the share URL", async () => {
  const calls = [];
  const fetchStub = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 302, headers: { location: SHARE_LOCATION } });
  };
  await resolveInstagramShare(shareOf("reel", "ABCDEFGH"), { fetch: fetchStub });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://www.instagram.com/share/reel/ABCDEFGH");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.redirect, "manual");
  assert.deepEqual(Object.keys(calls[0].init.headers), ["user-agent"]);
  assert.ok(calls[0].init.signal);
});

test("share resolution refuses anything but an https instagram post redirect", async () => {
  const refusals = {
    "foreign host": redirect(302, "https://evil.com/p/DDwv5NgM0XU/"),
    "lookalike host": redirect(302, "https://www.instagram.com.evil.com/p/DDwv5NgM0XU/"),
    "login redirect": redirect(302, "https://www.instagram.com/accounts/login/?next=%2Fshare%2Fp%2Fabc"),
    "profile path": redirect(302, "https://www.instagram.com/someone/"),
    "audio path": redirect(302, "https://www.instagram.com/reels/audio/123456789/"),
    "plain http": redirect(302, "http://www.instagram.com/p/DDwv5NgM0XU/"),
    "no location": redirect(302, undefined),
    "200 response": redirect(200, SHARE_LOCATION),
    "429 response": redirect(429, SHARE_LOCATION),
    "500 response": redirect(500, SHARE_LOCATION),
    "network error": async () => {
      throw new Error("boom");
    },
  };
  for (const [name, fetchStub] of Object.entries(refusals)) {
    assert.equal(await resolveInstagramShare(shareOf("p", "BAKO-f_Mje"), { fetch: fetchStub }), undefined, name);
  }
});

test("share resolution gives up when the request exceeds its timeout", async () => {
  const hanging = (url, init) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const started = Date.now();
  assert.equal(await resolveInstagramShare(shareOf("p", "BAKO-f_Mje"), { fetch: hanging, timeoutMs: 20 }), undefined);
  assert.ok(Date.now() - started < 2000);
});

test("unresolvable share links are rejected with share-unresolved", async () => {
  const result = await canonicaliseUrl("https://www.instagram.com/share/p/BAKO-f_Mje", resolvingTo("https://evil.com/"));
  assert.deepEqual(result, { ok: false, reason: "share-unresolved" });
});

test("denylisted tracking params are stripped from other hosts and nothing else", () => {
  const cases = [
    ["https://example.com/a?utm_source=x&UTM_Medium=y&id=7", "https://example.com/a?id=7"],
    ["https://example.com/a?fbclid=1&gclid=2&igsh=3&igshid=4&si=5&mc_eid=6", "https://example.com/a"],
    ["https://example.com/a?id=7&si=5#frag", "https://example.com/a?id=7#frag"],
    ["https://example.com/a?", "https://example.com/a"],
    ["https://example.com/a?utm_source=x#frag", "https://example.com/a#frag"],
    ["https://example.com/a?q=a%20b&t=30s", "https://example.com/a?q=a%20b&t=30s"],
    ["https://example.com/a?%75tm_source=x&k=1", "https://example.com/a?k=1"],
    ["https://example.com", "https://example.com"],
    ["https://youtu.be/abc?si=xyz&t=5", "https://youtu.be/abc?t=5"],
  ];
  for (const [input, expected] of cases) assert.equal(stripTrackingParams(input), expected, input);
});

test("other hosts are canonicalised with the denylist only", async () => {
  const result = await canonicaliseUrl("https://example.com/a?fbclid=1&keep=1");
  assert.deepEqual(result, { ok: true, url: "https://example.com/a?keep=1" });
});

test("X and Instagram non-post pages lose their whole query and fragment", async () => {
  assert.deepEqual(await canonicaliseUrl("https://x.com/jack?s=20&t=abc#top"), { ok: true, url: "https://x.com/jack" });
  assert.deepEqual(await canonicaliseUrl("https://www.instagram.com/someone/?igsh=abc"), {
    ok: true,
    url: "https://www.instagram.com/someone/",
  });
});

const appWith = (deps) => {
  const app = express();
  app.use(express.json());
  app.post("/shorten", async (req, res) => shortenHandler(deps)(req, res));
  return app;
};

const withApp = async (deps, run) => {
  const server = appWith(deps).listen(0);
  try {
    await run((fullURL) =>
      fetch(`http://127.0.0.1:${server.address().port}/shorten`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fullURL }),
      })
    );
  } finally {
    server.close();
  }
};

const memoryStore = (resolveShare) => {
  const rows = new Map();
  let next = 0;
  return {
    rows,
    deps: {
      canonicalise: (input) => canonicaliseUrl(input, resolveShare),
      findCodeByFullURL: async (url) => [...rows].find(([, v]) => v === url)?.[0],
      createShortUrl: async (code, url) => {
        if (rows.has(code)) return false;
        rows.set(code, url);
        return true;
      },
      generateCode: () => `code${next++}`,
    },
  };
};

test("the same post shared with different tracking tokens dedupes to one code", async () => {
  const { rows, deps } = memoryStore();
  await withApp(deps, async (post) => {
    const urls = [
      "https://x.com/jack/status/20?s=20&t=AAA",
      "https://twitter.com/other/status/20?s=46&t=BBB",
      "https://fxtwitter.com/jack/status/20",
      "https://x.com/i/status/20",
    ];
    const codes = [];
    for (const url of urls) codes.push((await (await post(url)).json()).url);
    assert.equal(new Set(codes).size, 1);
  });
  assert.deepEqual([...rows.values()], ["https://x.com/i/status/20"]);
});

test("stored values never contain tracking tokens, share codes or usernames", async () => {
  const { rows, deps } = memoryStore(resolvingTo(SHARE_LOCATION));
  await withApp(deps, async (post) => {
    for (const url of [
      "https://www.instagram.com/someone/p/DDwv5NgM0XU/?igsh=abc",
      "https://www.instagram.com/share/p/BAKO-f_Mje",
      "https://example.com/page?utm_source=a&igsh=b",
    ]) assert.equal((await post(url)).status, 200);
  });
  const stored = [...rows.values()].join(" ");
  assert.doesNotMatch(stored, /igsh|utm_|BAKO|someone/);
});

test("rejected links return 400 with a clear message and store nothing", async () => {
  const expected = [
    ["https://www.instagram.com/share/p/BAKO-f_Mje", "share-unresolved"],
    ["https://ddinstagram.com/p/DDwv5NgM0XU/", "instagram-mirror"],
    ["https://x.com/jack/status/abc", "invalid-post"],
    ["https://www.instagram.com/p/abc/", "invalid-post"],
  ];
  const { rows, deps } = memoryStore(resolvingTo("https://evil.com/"));
  await withApp(deps, async (post) => {
    for (const [url, reason] of expected) {
      const res = await post(url);
      assert.equal(res.status, 400, url);
      assert.deepEqual(await res.json(), { error: REJECTION_MESSAGES[reason] }, url);
    }
  });
  assert.equal(rows.size, 0);
  assert.match(REJECTION_MESSAGES["share-unresolved"], /paste/i);
});

test("share resolution resolves a relative Location against the share URL and still validates it", async () => {
  const shareRef = shareOf("p", "BAKO-f_Mje");
  assert.equal(await resolveInstagramShare(shareRef, { fetch: redirect(302, "/p/DDwv5NgM0XU/?igsh=x") }), POST);
  assert.equal(await resolveInstagramShare(shareRef, { fetch: redirect(302, "/accounts/login/?next=/p/x/") }), undefined);
});

test("Instagram comment links canonicalise to the post", async () => {
  for (const path of ["/p/DDwv5NgM0XU/c/17900000000000001/", "/p/DDwv5NgM0XU/c/17900000000000001/r/17900000000000002/", "/reel/DDwv5NgM0XU/c/17900000000000001"]) {
    const result = await canonicaliseUrl(`https://www.instagram.com${path}?igsh=x`, resolvingTo(SHARE_LOCATION));
    assert.deepEqual(result, { ok: true, url: `https://www.instagram.com/${path.split("/")[1]}/DDwv5NgM0XU/` }, path);
  }
});
