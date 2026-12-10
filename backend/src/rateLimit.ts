import { RequestHandler } from "express";
import RateLimit from "./models/RateLimit";

interface Limit {
  name: string;
  max: number;
  windowSeconds: number;
  perIp: boolean;
}

// Shared across all Lambda instances (stored in MongoDB), unlike an in-memory limiter.
const hit = async (key: string, windowSeconds: number) => {
  const window = Math.floor(Date.now() / 1000 / windowSeconds);
  const _id = `${key}:${window}`;
  const update = {
    $inc: { count: 1 },
    $setOnInsert: { expiresAt: new Date((window + 1) * windowSeconds * 1000) },
  };
  for (let attempt = 0; ; attempt++) {
    try {
      const doc = await RateLimit.findOneAndUpdate({ _id }, update, {
        upsert: true,
        new: true,
        lean: true,
      });
      return doc ? doc.count : 1;
    } catch (e: any) {
      // two concurrent upserts for a new window: the loser retries as an update
      if (e?.code === 11000 && attempt === 0) continue;
      throw e;
    }
  }
};

// req.ip is API Gateway's sourceIp (serverless-http sets it as the socket
// address). "trust proxy" is deliberately off so X-Forwarded-For can't spoof it.
export const rateLimit =
  (...limits: Limit[]): RequestHandler =>
  async (req, res, next) => {
    try {
      for (const limit of limits) {
        const key = limit.perIp ? `${limit.name}:ip:${req.ip}` : `${limit.name}:all`;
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
