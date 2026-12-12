import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePost } from "../dist/embed/parsePost.js";

test("accepts real post URLs", () => {
  assert.deepEqual(parsePost("https://www.instagram.com/reel/CuE2WNQs6vH/?igsh=abc"), { platform: "instagram", id: "CuE2WNQs6vH" });
  assert.deepEqual(parsePost("https://instagram.com/p/CuE2WNQs6vH"), { platform: "instagram", id: "CuE2WNQs6vH" });
  assert.deepEqual(parsePost("https://www.instagram.com/google/reels/CuE2WNQs6vH/"), { platform: "instagram", id: "CuE2WNQs6vH" });
  assert.deepEqual(parsePost("https://x.com/elonmusk/status/1585341984679469056?s=20"), { platform: "x", id: "1585341984679469056" });
  assert.deepEqual(parsePost("https://twitter.com/i/status/1585341984679469056"), { platform: "x", id: "1585341984679469056" });
  assert.deepEqual(parsePost("https://www.tiktok.com/@tiktok/video/7106594312292453675"), { platform: "tiktok", handle: "tiktok", id: "7106594312292453675" });
});

test("rejects lookalike hosts and userinfo tricks", () => {
  const rejected = [
    "https://instagram.com.evil.com/p/CuE2WNQs6vH/",
    "https://evilinstagram.com/p/CuE2WNQs6vH/",
    "https://www.instagram.com@evil.com/p/CuE2WNQs6vH/",
    "https://instagram.com:evil@evil.com/p/CuE2WNQs6vH/",
    "https://www.instagram.com:8443/p/CuE2WNQs6vH/",
    "https://user:pass@x.com/elonmusk/status/1585341984679469056",
    "https://x.com.evil.com/elonmusk/status/1585341984679469056",
    "https://nottwitter.com/a/status/1585341984679469056",
    "https://tiktok.com.evil.com/@tiktok/video/7106594312292453675",
    "https://vm.tiktok.com/ZMabc123/",
    "ftp://www.instagram.com/p/CuE2WNQs6vH/",
    "javascript:alert(1)",
    "not a url",
  ];
  for (const url of rejected) assert.equal(parsePost(url), undefined, url);
});

test("rejects paths that are not a single post", () => {
  const rejected = [
    "https://www.instagram.com/p/ab/",
    "https://www.instagram.com/p/CuE2WNQs6vH/../../evil",
    "https://www.instagram.com/p/CuE2WNQs6vH/extra",
    "https://www.instagram.com/google/",
    "https://x.com/elonmusk/status/abc",
    "https://x.com/elonmusk/status/123/../../evil",
    "https://x.com/elonmusk",
    "https://www.tiktok.com/@tik tok/video/1",
    "https://www.tiktok.com/@tiktok/video/12ab",
    "https://www.tiktok.com/@tiktok",
  ];
  for (const url of rejected) assert.equal(parsePost(url), undefined, url);
});

test("parses YouTube watch, short, shorts and youtu.be links and rejects bad ids", async () => {
  const { parsePost } = await import("../dist/embed/parsePost.js");
  const id = "dQw4w9WgXcQ";
  for (const u of [`https://www.youtube.com/watch?v=${id}&t=1`, `https://m.youtube.com/watch?v=${id}`, `https://youtube.com/shorts/${id}`, `https://youtu.be/${id}`]) {
    assert.deepEqual(parsePost(u), { platform: "youtube", id }, u);
  }
  for (const u of ["https://www.youtube.com/watch?v=short", "https://youtu.be/dQw4w9WgXcQ1", "https://www.youtube.com/watch?v=dQw4w9WgXc!"]) {
    assert.equal(parsePost(u), undefined, u);
  }
});

test("accepts the same hosts as the canonicaliser", () => {
  const id = "1585341984679469056";
  for (const host of ["mobile.x.com", "m.twitter.com", "www.twitter.com", "fxtwitter.com", "d.fxtwitter.com"]) {
    assert.deepEqual(parsePost(`https://${host}/jack/status/${id}`), { platform: "x", id }, host);
  }
  for (const host of ["m.instagram.com", "instagr.am"]) {
    assert.deepEqual(parsePost(`https://${host}/p/CuE2WNQs6vH/`), { platform: "instagram", id: "CuE2WNQs6vH" }, host);
  }
  assert.equal(parsePost("https://ddinstagram.com/p/CuE2WNQs6vH/"), undefined);
});

test("share links and audio pages are not posts", () => {
  assert.equal(parsePost("https://www.instagram.com/share/reel/BAKO-f_Mje"), undefined);
  assert.equal(parsePost("https://www.instagram.com/share/p/BAKO-f_Mje"), undefined);
  assert.equal(parsePost("https://www.instagram.com/reels/audio/123456789/"), undefined);
  assert.equal(parsePost("https://www.instagram.com/reel/audio/"), undefined);
});
