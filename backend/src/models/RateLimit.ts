import mongoose from "mongoose";

// Fixed-window counters. Documents delete themselves via the TTL index once
// their window ends, so this collection stays tiny.
const RateLimitSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export default mongoose.model<{ _id: string; count: number; expiresAt: Date }>(
  "RateLimits",
  RateLimitSchema
);
