import { test } from "node:test";
import assert from "node:assert/strict";
import { doc } from "../dist/dynamo.js";
import { consumeFetchBudget, consumeStatusBudget, DAILY_X_STATUS_CAP, resetExhaustedBudget } from "../dist/embed/fetchBudget.js";
import { liveEmbedDeps } from "../dist/embed/liveDeps.js";
import { resolveCrawlerResponse } from "../dist/embed/resolveCrawler.js";
import { makeDeps } from "./embedHelpers.mjs";

const NOW_MS = 1_800_000_000_000;

test("once the daily cap rejects, later calls that day make no DynamoDB writes", async (t) => {
  process.env.RATE_LIMITS_TABLE = "limits";
  resetExhaustedBudget();
  const send = t.mock.method(doc, "send", async () => {
    throw Object.assign(new Error("cap"), { name: "ConditionalCheckFailedException" });
  });
  assert.equal(await consumeFetchBudget(NOW_MS), false);
  assert.equal(await consumeFetchBudget(NOW_MS + 1000), false);
  assert.equal(await consumeFetchBudget(NOW_MS + 2000), false);
  assert.equal(send.mock.callCount(), 1);
  resetExhaustedBudget();
});

test("a DynamoDB error while loading the link falls back to a redirect", async () => {
  const { deps } = makeDeps({
    loadLink: async () => {
      throw new Error("ProvisionedThroughputExceededException");
    },
  });
  assert.deepEqual(await resolveCrawlerResponse("abc", deps), { kind: "redirect", url: undefined });
});

test("the X status route counts against its own daily key, never the site-wide embed-fetch key", async (t) => {
  process.env.RATE_LIMITS_TABLE = "limits";
  resetExhaustedBudget();
  const sent = [];
  t.mock.method(doc, "send", async (command) => {
    sent.push(command.input);
    return {};
  });
  assert.equal(await liveEmbedDeps.consumeStatusBudget(NOW_MS), true);
  assert.equal(liveEmbedDeps.consumeStatusBudget, consumeStatusBudget);
  assert.notEqual(liveEmbedDeps.consumeStatusBudget, liveEmbedDeps.consumeFetchBudget);
  assert.match(sent[0].Key.id, /^x-status#/);
  assert.equal(sent[0].ExpressionAttributeValues[":cap"], DAILY_X_STATUS_CAP);
});
