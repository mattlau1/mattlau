import { test } from "node:test";
import assert from "node:assert/strict";
import { scrubStoredUrls } from "../dist/scrubStoredUrls.js";

const SHARE = "https://www.instagram.com/share/p/BAKO-f_Mje";
const TRACKED_X = "https://x.com/jack/status/20?s=20&t=AAA";
const CLEAN_X = "https://x.com/i/status/20";
const CLEAN_OTHER = "https://example.com/page";

const stubStore = (rows) => {
  const data = new Map(rows.map(([code, fullURL]) => [code, { fullURL, embed: { title: "cached" }, embedExpiresAt: 1 }]));
  const writes = [];
  return {
    data,
    writes,
    store: {
      scan: async (visit) => {
        for (const [code, row] of [...data]) await visit({ code, fullURL: row.fullURL });
      },
      replaceUrl: async (code, oldURL, newURL) => {
        const row = data.get(code);
        if (!row || row.fullURL !== oldURL) return false;
        writes.push(code);
        data.set(code, { fullURL: newURL });
        return true;
      },
    },
  };
};

const rows = () => [
  ["aaa", TRACKED_X],
  ["bbb", CLEAN_X],
  ["ccc", CLEAN_OTHER],
  ["ddd", "https://example.com/p?utm_source=a&fbclid=1"],
  ["eee", SHARE],
  ["fff", "https://x.com/jack/status/abc"],
];

test("dry run reports counts and writes nothing", async () => {
  const { store, writes, data } = stubStore(rows());
  const report = await scrubStoredUrls(store, { apply: false });
  assert.deepEqual(report, {
    scanned: 6,
    unchanged: 2,
    wouldChange: 2,
    changed: 0,
    shareLinks: 1,
    sharesResolved: 0,
    sharesFlagged: 1,
    rejected: 1,
    conflicts: 0,
  });
  assert.deepEqual(writes, []);
  assert.equal(data.get("aaa").fullURL, TRACKED_X);
  assert.ok(data.get("aaa").embed);
});

test("apply rewrites changed rows in place, keeps codes, clears nothing else and flags shares", async () => {
  const { store, data } = stubStore(rows());
  const report = await scrubStoredUrls(store, { apply: true });
  assert.equal(report.changed, 2);
  assert.equal(report.sharesFlagged, 1);
  assert.equal(data.get("aaa").fullURL, CLEAN_X);
  assert.equal(data.get("ddd").fullURL, "https://example.com/p");
  assert.equal(data.get("eee").fullURL, SHARE);
  assert.equal(data.get("fff").fullURL, "https://x.com/jack/status/abc");
  assert.ok(data.get("bbb").embed);
  assert.equal(data.size, 6);
});

test("apply with share resolution rewrites share rows through the resolver once", async () => {
  const { store, data } = stubStore([["eee", SHARE], ["ggg", "https://www.instagram.com/share/reel/ABCDEFGH"]]);
  const calls = [];
  const resolveShare = async (share) => {
    calls.push(share.code);
    return share.code === "BAKO-f_Mje" ? "https://www.instagram.com/p/DDwv5NgM0XU/" : undefined;
  };
  const report = await scrubStoredUrls(store, { apply: true, resolveShares: true, resolveShare });
  assert.deepEqual(calls.sort(), ["ABCDEFGH", "BAKO-f_Mje"]);
  assert.equal(report.sharesResolved, 1);
  assert.equal(report.sharesFlagged, 1);
  assert.equal(data.get("eee").fullURL, "https://www.instagram.com/p/DDwv5NgM0XU/");
  assert.equal(data.get("ggg").fullURL, "https://www.instagram.com/share/reel/ABCDEFGH");
});

test("dry run never resolves share links", async () => {
  const { store } = stubStore([["eee", SHARE]]);
  const resolveShare = async () => {
    throw new Error("must not be called");
  };
  const report = await scrubStoredUrls(store, { apply: false, resolveShares: true, resolveShare });
  assert.equal(report.shareLinks, 1);
});

test("a row changed since the scan is counted as a conflict, not overwritten", async () => {
  const { store, data } = stubStore([["aaa", TRACKED_X]]);
  const realReplace = store.replaceUrl;
  store.replaceUrl = async (code, oldURL, newURL) => {
    data.get(code).fullURL = "https://example.com/moved";
    return realReplace(code, oldURL, newURL);
  };
  const report = await scrubStoredUrls(store, { apply: true });
  assert.equal(report.conflicts, 1);
  assert.equal(report.changed, 0);
  assert.equal(data.get("aaa").fullURL, "https://example.com/moved");
});

test("the report holds counts only", async () => {
  const { store } = stubStore(rows());
  const report = await scrubStoredUrls(store, { apply: false });
  for (const value of Object.values(report)) assert.equal(typeof value, "number");
});
