import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { doc, isConditionFailure, requireEnv } from "../dynamo";

export const DAILY_FETCH_CAP = 300;
const SECONDS_PER_DAY = 86400;
const KEEP_COUNTER_DAYS = 2;

export const DAILY_WAIT_CAP = 600;

export const DAILY_X_STATUS_CAP = 300;

const dayKey = (prefix: string, nowMs: number) => `${prefix}#${new Date(nowMs).toISOString().slice(0, 10)}`;

export const budgetKey = (nowMs: number) => dayKey("embed-fetch", nowMs);

const exhaustedKeys = new Set<string>();

export const resetExhaustedBudget = () => {
  exhaustedKeys.clear();
};

export const createDailyBudget = (prefix: string, cap: number) => async (nowMs: number) => {
  const key = dayKey(prefix, nowMs);
  if (exhaustedKeys.has(key)) return false;
  try {
    await doc.send(
      new UpdateCommand({
        TableName: requireEnv("RATE_LIMITS_TABLE"),
        Key: { id: key },
        UpdateExpression: "ADD #count :one SET expiresAt = :expiresAt",
        ConditionExpression: "attribute_not_exists(#count) OR #count < :cap",
        ExpressionAttributeNames: { "#count": "count" },
        ExpressionAttributeValues: {
          ":one": 1,
          ":cap": cap,
          ":expiresAt": Math.floor(nowMs / 1000) + KEEP_COUNTER_DAYS * SECONDS_PER_DAY,
        },
      })
    );
    return true;
  } catch (e) {
    if (isConditionFailure(e)) {
      exhaustedKeys.add(key);
      return false;
    }
    throw e;
  }
};

export const consumeFetchBudget = createDailyBudget("embed-fetch", DAILY_FETCH_CAP);

export const consumeWaitBudget = createDailyBudget("pending-wait", DAILY_WAIT_CAP);

export const consumeStatusBudget = createDailyBudget("x-status", DAILY_X_STATUS_CAP);
