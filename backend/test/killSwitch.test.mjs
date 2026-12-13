import { test } from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../dist/killSwitch.js";
import { isCapacityError } from "../dist/capacity.js";

test("the kill switch reserves zero concurrency on the target function only", async () => {
  const sent = [];
  await createHandler({ send: async (command) => sent.push(command.input) }, "backend-fn")();
  assert.deepEqual(sent, [{ FunctionName: "backend-fn", ReservedConcurrentExecutions: 0 }]);
});

test("a budget alert delivered through SNS engages the kill switch on the target function", async () => {
  const sent = [];
  const budgetAlert = {
    Records: [
      {
        EventSource: "aws:sns",
        Sns: {
          Subject: "AWS Budgets: mattlau-backend-e2e-account-daily-cost has exceeded your alert threshold",
          Message: "AWS Budget Notification: actual cost is greater than 100% of the daily budget",
        },
      },
    ],
  };
  await createHandler({ send: async (command) => sent.push(command.input) }, "backend-e2e-fn")(budgetAlert);
  assert.deepEqual(sent, [{ FunctionName: "backend-e2e-fn", ReservedConcurrentExecutions: 0 }]);
});

test("the kill switch refuses to run without a target", async () => {
  await assert.rejects(createHandler({ send: async () => {} }, undefined)(), /TARGET_FUNCTION_NAME/);
});

test("DynamoDB throttling is recognised as a capacity error", () => {
  assert.equal(isCapacityError({ name: "ProvisionedThroughputExceededException" }), true);
  assert.equal(isCapacityError({ name: "Whatever", $retryable: { throttling: true } }), true);
  assert.equal(isCapacityError({ name: "ConditionalCheckFailedException" }), false);
  assert.equal(isCapacityError(undefined), false);
});
