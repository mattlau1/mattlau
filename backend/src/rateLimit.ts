import { RequestHandler } from "express";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { doc, requireEnv } from "./dynamo";
import { clientIp } from "./clientIp";

export interface Limit {
  name: string;
  max: number;
  windowSeconds: number;
  perIp: boolean;
}

const dynamoHit = async (key: string, windowSeconds: number) => {
  const window = Math.floor(Date.now() / 1000 / windowSeconds);
  const res = await doc.send(
    new UpdateCommand({
      TableName: requireEnv("RATE_LIMITS_TABLE"),
      Key: { id: `${key}:${window}` },
      UpdateExpression: "ADD #count :one SET expiresAt = :expiresAt",
      ExpressionAttributeNames: { "#count": "count" },
      ExpressionAttributeValues: { ":one": 1, ":expiresAt": (window + 1) * windowSeconds },
      ReturnValues: "UPDATED_NEW",
    })
  );
  return res.Attributes?.count as number;
};

export type Hit = (key: string, windowSeconds: number) => Promise<number>;

export const createRateLimit =
  (hit: Hit) =>
  (...limits: Limit[]): RequestHandler =>
  async (req, res, next) => {
    try {
      for (const limit of limits) {
        const key = limit.perIp ? `${limit.name}:ip:${clientIp(req.headers, req.socket.remoteAddress)}` : `${limit.name}:all`;
        const count = await hit(key, limit.windowSeconds);
        if (count > limit.max) {
          res.set("Retry-After", String(limit.windowSeconds));
          res.sendStatus(429);
          return;
        }
      }
      next();
    } catch (e) {
      next(e);
    }
  };

export const rateLimit = createRateLimit(dynamoHit);
