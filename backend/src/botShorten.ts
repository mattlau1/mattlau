import { RequestHandler } from "express";
import { createHash, timingSafeEqual } from "crypto";
import { Limit } from "./rateLimit";

export const BOT_TOKEN_HEADER = "x-bot-token";

export const botShortenLimits = (hourly: number, daily: number): Limit[] => [
  { name: "shorten-bot", perIp: false, max: hourly, windowSeconds: 3600 },
  { name: "shorten-bot", perIp: false, max: daily, windowSeconds: 86400 },
];

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();

export const tokenMatches = (expected: string, given: string) => timingSafeEqual(sha256(expected), sha256(given));

export const selectShortenLimit =
  (expectedToken: string | undefined, botLimit: RequestHandler, publicLimit: RequestHandler): RequestHandler =>
  (req, res, next) => {
    const given = req.get(BOT_TOKEN_HEADER);
    if (given === undefined) return publicLimit(req, res, next);
    if (!expectedToken || !tokenMatches(expectedToken, given)) {
      res.sendStatus(401);
      return;
    }
    res.locals.botAuthenticated = true;
    return botLimit(req, res, next);
  };
