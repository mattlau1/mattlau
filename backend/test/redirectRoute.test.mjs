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

test("Discordbot with an X video gets the card page with a Mastodon activity link", async () => {
  const X_VIDEO = "https://video.twimg.com/v.mp4";
  const { deps } = makeDeps({ loadLink: async () => ({ fullURL: "https://x.com/i/status/20", embed: { platform: "x", title: "t", description: "d", video: { url: X_VIDEO, width: 1, height: 1 } }, embedExpiresAt: 1_800_000_600 }) });
  await withServer(deps, async (base) => {
    const res = await get(base, "Discordbot/2.0");
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<meta property="og:video" content="https:\/\/video.twimg.com\/v.mp4">/);
    assert.match(html, /<meta property="og:description" content="d">/);
    assert.match(html, /<link href="https:\/\/www.mattlau.dev\/users\/x\/statuses\/abc" rel="alternate" type="application\/activity\+json">/);
  });
});

const X_POST = "https://x.com/i/status/20";
const xLink = { loadLink: async () => ({ fullURL: X_POST, embed: { platform: "x", title: "t", description: "d" }, embedExpiresAt: 1_800_000_600 }) };

test("Discordbot with an X post without video gets the card page", async () => {
  const { deps } = makeDeps(xLink);
  await withServer(deps, async (base) => {
    const res = await get(base, "Discordbot/2.0");
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<link rel="canonical" href="https:\/\/x.com\/i\/status\/20">/);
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

const tweetUser = { screen_name: "someone", name: "Some One", id_str: "7", profile_image_url_https: "https://pbs.twimg.com/a.jpg" };
const videoDetail = { type: "video", media_url_https: "https://pbs.twimg.com/t.jpg", original_info: { width: 640, height: 360 }, video_info: { variants: [{ content_type: "video/mp4", bitrate: 1, url: "https://video.twimg.com/v.mp4" }] } };
const photoDetail = { type: "photo", media_url_https: "https://pbs.twimg.com/p.jpg", original_info: { width: 10, height: 20 } };
const tweetJson = (extra = {}) => ({ __typename: "Tweet", id_str: "20", text: "hello &amp; world https://t.co/abc", created_at: "2022-10-26T18:00:00.000Z", lang: "en", user: tweetUser, ...extra });
const xDeps = (body, extra = {}) => {
  const fetched = [];
  const made = makeDeps({
    ...xLink,
    fetch: async (url) => {
      fetched.push(url);
      return typeof body === "function" ? body(url) : new Response(JSON.stringify(body), { status: 200 });
    },
    ...extra,
  });
  return { ...made, fetched };
};
const getStatus = (base, path = "/api/v1/statuses/abc") => fetch(`${base}${path}`);

test("the Mastodon status route maps a syndicated tweet to text plus media attachments", async () => {
  const { deps } = xDeps(tweetJson({ mediaDetails: [videoDetail, photoDetail] }));
  await withServer(deps, async (base) => {
    const res = await getStatus(base);
    assert.equal(res.status, 200);
    const status = await res.json();
    assert.equal(status.id, "abc");
    assert.equal(status.url, "https://x.com/someone/status/20");
    assert.equal(status.content, "<p>hello &amp; world</p>");
    assert.equal(status.account.username, "someone");
    assert.deepEqual(status.media_attachments.map((a) => [a.type, a.url]), [["video", "https://video.twimg.com/v.mp4"], ["image", "https://pbs.twimg.com/p.jpg"]]);
  });
});

test("the status route answers on the path CloudFront forwards after stripping /api", async () => {
  const { deps } = xDeps(tweetJson());
  await withServer(deps, async (base) => {
    const res = await getStatus(base, "/v1/statuses/abc");
    assert.equal(res.status, 200);
    assert.equal((await res.json()).account.username, "someone");
  });
});

test("the status route is keyed on short codes and never proxies arbitrary tweets", async () => {
  for (const loadLink of [async () => undefined, async () => ({ fullURL: "https://www.instagram.com/reel/CuE2WNQs6vH/" }), async () => ({ reservedAt: 1 })]) {
    const { deps, fetched } = xDeps(tweetJson(), { loadLink });
    await withServer(deps, async (base) => {
      const res = await getStatus(base, "/api/v1/statuses/1585341984679469056");
      assert.equal(res.status, 404);
      assert.deepEqual(fetched, []);
    });
  }
  const { deps, fetched } = xDeps(tweetJson());
  await withServer(deps, async (base) => {
    assert.equal((await getStatus(base, "/api/v1/statuses/a.b")).status, 404);
    assert.deepEqual(fetched, []);
  });
});

test("the status JSON is cacheable and a repeat unfurl does not refetch syndication", async () => {
  const { deps, fetched } = xDeps(tweetJson());
  await withServer(deps, async (base) => {
    const first = await getStatus(base);
    assert.equal(first.headers.get("cache-control"), "public, max-age=600");
    const second = await getStatus(base);
    assert.equal(second.status, 200);
    assert.equal(fetched.length, 1);
  });
});

test("a quote tweet carries the quoted author and text, and borrows its media when the outer tweet has none", async () => {
  const quoted = { id_str: "9", text: "Flight 5 &lt;test&gt; https://t.co/q", user: { screen_name: "SpaceX", name: "SpaceX" }, mediaDetails: [videoDetail] };
  const { deps } = xDeps(tweetJson({ text: "outer https://t.co/link", quoted_tweet: quoted }));
  await withServer(deps, async (base) => {
    const status = await (await getStatus(base)).json();
    assert.equal(status.content, "<p>outer</p><p>Quoting SpaceX (@SpaceX):<br>Flight 5 &lt;test&gt;</p>");
    assert.deepEqual(status.media_attachments.map((a) => a.url), ["https://video.twimg.com/v.mp4"]);
  });
  const own = xDeps(tweetJson({ mediaDetails: [photoDetail], quoted_tweet: { __typename: "TweetWithVisibilityResults", tweet: { __typename: "Tweet", ...quoted } } }));
  await withServer(own.deps, async (base) => {
    const status = await (await getStatus(base)).json();
    assert.match(status.content, /Quoting SpaceX \(@SpaceX\)/);
    assert.deepEqual(status.media_attachments.map((a) => a.url), ["https://pbs.twimg.com/p.jpg"]);
  });
});

test("a tweet wrapped in visibility results still maps to a status", async () => {
  const { deps } = xDeps({ __typename: "TweetWithVisibilityResults", tweet: tweetJson() });
  await withServer(deps, async (base) => {
    assert.equal((await (await getStatus(base)).json()).account.username, "someone");
  });
});

const storedXLink = {
  loadLink: async () => ({
    fullURL: X_POST,
    embed: { platform: "x", title: "Some One (@someone)", description: "stored text", image: "https://pbs.twimg.com/t.jpg", video: { url: "https://video.twimg.com/v.mp4", width: 640, height: 360 } },
    embedExpiresAt: 1_800_000_600,
  }),
};

test("deleted, protected or unreachable tweets fall back to the stored card, never a 5xx", async () => {
  const failures = [
    () => new Response("", { status: 404 }),
    () => new Response(JSON.stringify({ __typename: "TweetTombstone", tombstone: { text: { text: "deleted" } } }), { status: 200 }),
    () => new Response("not json", { status: 200 }),
    () => new Response("", { status: 503 }),
    () => {
      throw new Error("network");
    },
  ];
  for (const body of failures) {
    const { deps } = xDeps(body, storedXLink);
    await withServer(deps, async (base) => {
      const res = await getStatus(base);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "public, max-age=60");
      const status = await res.json();
      assert.equal(status.content, "<p>stored text</p>");
      assert.equal(status.account.username, "someone");
      assert.deepEqual(status.media_attachments.map((a) => [a.type, a.url, a.preview_url]), [["video", "https://video.twimg.com/v.mp4", "https://pbs.twimg.com/t.jpg"]]);
    });
  }
  const capped = xDeps(tweetJson(), { ...storedXLink, consumeStatusBudget: async () => false });
  await withServer(capped.deps, async (base) => {
    const res = await getStatus(base);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).content, "<p>stored text</p>");
    assert.deepEqual(capped.fetched, []);
  });
});

const SNOWFLAKE_POST = "https://x.com/someone/status/1585341984679469056";
const deletedTweet = (extra = {}) => xDeps(() => new Response("", { status: 404 }), { ...storedXLink, ...extra });

test("repeat GETs on a deleted tweet spend one status-route unit and none of the site-wide fetch budget", async () => {
  const { deps, calls, fetched } = deletedTweet();
  await withServer(deps, async (base) => {
    for (let i = 0; i < 10; i += 1) {
      const res = await getStatus(base);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).content, "<p>stored text</p>");
    }
  });
  assert.equal(fetched.length, 1);
  assert.equal(calls.statusBudget, 1);
  assert.equal(calls.budget, 0);
});

test("concurrent GETs for one code share a single syndication fetch and budget unit", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { deps, calls, fetched } = xDeps(async () => {
    await gate;
    return new Response(JSON.stringify(tweetJson()), { status: 200 });
  });
  await withServer(deps, async (base) => {
    const responses = Array.from({ length: 10 }, () => getStatus(base));
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();
    for (const res of await Promise.all(responses)) {
      assert.equal(res.status, 200);
      assert.equal((await res.json()).account.username, "someone");
    }
  });
  assert.equal(fetched.length, 1);
  assert.equal(calls.statusBudget, 1);
  assert.equal(calls.budget, 0);
});

test("a failed status lookup is retried only after the negative cache expires", async () => {
  let now = 1_800_000_000_000;
  const { deps, calls } = deletedTweet({ nowMs: () => now });
  await withServer(deps, async (base) => {
    await getStatus(base);
    now += 299_000;
    await getStatus(base);
    assert.equal(calls.statusBudget, 1);
    now += 2_000;
    await getStatus(base);
    assert.equal(calls.statusBudget, 2);
  });
  assert.equal(calls.budget, 0);
});

test("unknown codes, non-X links and stored embed failures never touch syndication or any budget", async () => {
  for (const loadLink of [async () => undefined, async () => ({ fullURL: "https://www.instagram.com/reel/CuE2WNQs6vH/" }), async () => ({ fullURL: X_POST, embed: null, embedExpiresAt: 1 })]) {
    const { deps, calls, fetched } = xDeps(tweetJson(), { loadLink });
    await withServer(deps, async (base) => {
      for (let i = 0; i < 5; i += 1) assert.equal((await getStatus(base, `/api/v1/statuses/code${i}`)).status, 404);
    });
    assert.deepEqual(fetched, []);
    assert.equal(calls.statusBudget, 0);
    assert.equal(calls.budget, 0);
  }
});

test("a flood across many X codes is bounded by the status route's own budget and leaves the site-wide budget untouched", async () => {
  let statusUnits = 0;
  const { deps, calls, fetched } = deletedTweet({
    consumeStatusBudget: async () => {
      statusUnits += 1;
      return statusUnits <= 3;
    },
  });
  await withServer(deps, async (base) => {
    for (let i = 0; i < 40; i += 1) assert.equal((await getStatus(base, `/api/v1/statuses/flood${i}`)).status, 200);
  });
  assert.equal(fetched.length, 3);
  assert.equal(calls.budget, 0);
});

test("the status route keeps serving fresh tweets when the site-wide fetch budget is spent", async () => {
  const { deps, calls } = xDeps(tweetJson(), { consumeFetchBudget: async () => false });
  await withServer(deps, async (base) => {
    assert.equal((await (await getStatus(base)).json()).content, "<p>hello &amp; world</p>");
  });
  assert.equal(calls.statusBudget, 1);
});

test("the stored-card fallback dates the status from the tweet id and never invents an @x author", async () => {
  const stored = (title, fullURL) => ({ loadLink: async () => ({ fullURL, embed: { platform: "x", title, description: "d" }, embedExpiresAt: 1 }) });
  const dated = deletedTweet(stored("Some One (@someone)", SNOWFLAKE_POST));
  await withServer(dated.deps, async (base) => {
    assert.equal((await (await getStatus(base)).json()).created_at, "2022-10-26T18:45:58.034Z");
  });
  const undated = deletedTweet(stored("Some One (@someone)", X_POST));
  await withServer(undated.deps, async (base) => {
    assert.equal((await (await getStatus(base)).json()).created_at, new Date(1_800_000_000_000).toISOString());
  });
  const fromUrl = deletedTweet(stored("odd title", SNOWFLAKE_POST));
  await withServer(fromUrl.deps, async (base) => {
    const { account } = await (await getStatus(base)).json();
    assert.deepEqual([account.display_name, account.username, account.url], ["odd title", "someone", "https://x.com/someone"]);
  });
  const anonymous = deletedTweet(stored("", X_POST));
  await withServer(anonymous.deps, async (base) => {
    const { account } = await (await getStatus(base)).json();
    assert.deepEqual([account.display_name, account.username, account.url], ["X", "x.com", X_POST]);
  });
});

test("a syndicated tweet without a usable created_at is dated from its id", async () => {
  const { deps } = xDeps(tweetJson({ id_str: "1585341984679469056", created_at: "garbage" }));
  await withServer(deps, async (base) => {
    assert.equal((await (await getStatus(base)).json()).created_at, "2022-10-26T18:45:58.034Z");
  });
});

test("with no stored card or a failing store the status route answers 404, not 5xx", async () => {
  const bare = xDeps(() => new Response("", { status: 404 }), { loadLink: async () => ({ fullURL: X_POST }) });
  await withServer(bare.deps, async (base) => {
    assert.equal((await getStatus(base)).status, 404);
  });
  const broken = xDeps(tweetJson(), {
    loadLink: async () => {
      throw new Error("dynamo down");
    },
  });
  await withServer(broken.deps, async (base) => {
    assert.equal((await getStatus(base)).status, 404);
  });
});

test("an X post whose syndication fails sends Discordbot to the post rather than an error", async () => {
  const { deps } = makeDeps({ loadLink: async () => ({ fullURL: X_POST }), fetch: async () => new Response("", { status: 404 }) });
  await withServer(deps, async (base) => {
    const res = await get(base, "Discordbot/2.0");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), X_POST);
  });
});

test("crawlers other than Discordbot get the X card page without the activity link", async () => {
  const { deps } = makeDeps(xLink);
  await withServer(deps, async (base) => {
    const res = await get(base, "Slackbot-LinkExpanding 1.0");
    assert.equal(res.status, 200);
    assert.doesNotMatch(await res.text(), /activity\+json/);
  });
});

test("Discord gets a video attachment when X syndication and its cached card have failed", async () => {
  const videoUrl = "https://video.twimg.com/ext_tw_video/123/pu/vid/720x1000/clip.mp4";
  const imageUrl = "https://pbs.twimg.com/ext_tw_video_thumb/123/pu/img/clip.jpg";
  const fullURL = "https://x.com/i/status/2133903395224424572";
  for (const embed of [null, { platform: "x", title: "Suraj (@surajdobar)", description: "☠️", image: imageUrl }]) {
    const { deps } = xDeps(() => new Response("", { status: 403 }), { loadLink: async () => ({ fullURL, embed, embedExpiresAt: 1_800_000_600, videoUrl, imageUrl, videoWidth: 720, videoHeight: 1000, xTitle: "Suraj (@surajdobar)", xDescription: "☠️" }) });
    await withServer(deps, async (base) => {
      const card = await get(base, "Discordbot/2.0");
      assert.equal(card.status, 200);
      const html = await card.text();
      assert.match(html, /activity\+json/);
      assert.match(html, /og:video" content="https:\/\/video\.twimg\.com/);
      const res = await getStatus(base);
      assert.equal(res.status, 200);
      const status = await res.json();
      assert.equal(status.account.display_name, "Suraj");
      assert.equal(status.account.username, "surajdobar");
      assert.equal(status.content, "<p>☠️</p>");
      assert.deepEqual(status.media_attachments.map((a) => [a.type, a.url, a.meta.original.width, a.meta.original.height]), [["video", videoUrl, 720, 1000]]);
    });
  }
});
