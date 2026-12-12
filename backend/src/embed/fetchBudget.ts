import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { doc, isConditionFailure, requireEnv } from "../dynamo";

export const DAILY_FETCH_CAP = 300;
const SECONDS_PER_DAY = 86400;
const KEEP_COUNTER_DAYS = 2;

export const budgetKey = (nowMs: number) => `embed-fetch#${new Date(nowMs).toISOString().slice(0, 10)}`;

export const consumeFetchBudget = async (nowMs: number) => {
  try {
    await doc.send(
      new UpdateCommand({
        TableName: requireEnv("RATE_LIMITS_TABLE"),
        Key: { id: budgetKey(nowMs) },
        UpdateExpression: "ADD #count :one SET expiresAt = :expiresAt",
        ConditionExpression: "attribute_not_exists(#count) OR #count < :cap",
        ExpressionAttributeNames: { "#count": "count" },
        ExpressionAttributeValues: {
          ":one": 1,
          ":cap": DAILY_FETCH_CAP,
          ":expiresAt": Math.floor(nowMs / 1000) + KEEP_COUNTER_DAYS * SECONDS_PER_DAY,
        },
      })
    );
    return true;
  } catch (e) {
    if (isConditionFailure(e)) return false;
    throw e;
  }
};
