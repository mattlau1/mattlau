import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { doc, isConditionFailure, requireEnv } from "./dynamo";
import { MAX_OUTSTANDING_RESERVATIONS, OutstandingCounter, RESERVATION_TTL_SECONDS } from "./reservations";

const windowOf = (nowMs: number) => Math.floor(nowMs / 1000 / RESERVATION_TTL_SECONDS);

export const outstandingKey = (window: number) => `reserved-outstanding#${window}`;

const table = () => requireEnv("RATE_LIMITS_TABLE");

const countIn = async (window: number) => {
  const res = await doc.send(new GetCommand({ TableName: table(), Key: { id: outstandingKey(window) }, ConsistentRead: true }));
  return (res.Item?.count as number | undefined) ?? 0;
};

export const outstandingCounter: OutstandingCounter = {
  async claimOutstanding(count, nowMs) {
    const window = windowOf(nowMs);
    const room = MAX_OUTSTANDING_RESERVATIONS - (await countIn(window - 1)) - count;
    if (room < 0) return false;
    try {
      await doc.send(
        new UpdateCommand({
          TableName: table(),
          Key: { id: outstandingKey(window) },
          UpdateExpression: "ADD #count :n SET expiresAt = :expiresAt",
          ConditionExpression: "attribute_not_exists(#count) OR #count <= :room",
          ExpressionAttributeNames: { "#count": "count" },
          ExpressionAttributeValues: { ":n": count, ":room": room, ":expiresAt": (window + 2) * RESERVATION_TTL_SECONDS },
        })
      );
      return true;
    } catch (e) {
      if (isConditionFailure(e)) return false;
      throw e;
    }
  },
  async releaseOutstanding(count, reservedAtMs) {
    try {
      await doc.send(
        new UpdateCommand({
          TableName: table(),
          Key: { id: outstandingKey(windowOf(reservedAtMs)) },
          UpdateExpression: "ADD #count :minus",
          ConditionExpression: "#count >= :n",
          ExpressionAttributeNames: { "#count": "count" },
          ExpressionAttributeValues: { ":minus": -count, ":n": count },
        })
      );
    } catch (e) {
      if (!isConditionFailure(e)) throw e;
    }
  },
};
