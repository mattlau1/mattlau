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
  const capped = xDeps(tweetJson(), { ...storedXLink, consumeFetchBudget: async () => false });
  await withServer(capped.deps, async (base) => {
    assert.equal((await getStatus(base)).status, 200);
    assert.deepEqual(capped.fetched, []);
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
