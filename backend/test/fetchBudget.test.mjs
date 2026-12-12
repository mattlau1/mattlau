import { test } from "node:test";
import assert from "node:assert/strict";
import { doc } from "../dist/dynamo.js";
import { consumeFetchBudget, resetExhaustedBudget } from "../dist/embed/fetchBudget.js";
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
