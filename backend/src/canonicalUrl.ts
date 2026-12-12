import {
  canonicalInstagramUrl,
  canonicalXUrl,
  hostFamily,
  InstagramShareRef,
  looksLikeInstagramPost,
  looksLikeXPost,
  normaliseHost,
  parseInstagramPost,
  parseInstagramShare,
  parseXPost,
} from "./postUrl";
import { ShareResolver, resolveInstagramShare } from "./resolveShare";
import { stripTrackingParams } from "./trackingParams";

export type RejectReason = "invalid-post" | "instagram-mirror";

export type Outcome =
  | { type: "url"; url: string }
  | { type: "share"; share: InstagramShareRef }
  | { type: "reject"; reason: RejectReason };

export type CanonicalResult =
  | { ok: true; url: string }
  | { ok: false; reason: RejectReason | "share-unresolved" };

const rejected = (reason: RejectReason): Outcome => ({ type: "reject", reason });

const withoutQueryOrFragment = (url: URL): Outcome => {
  const clean = new URL(url.href);
  clean.search = "";
  clean.hash = "";
  return { type: "url", url: clean.href };
};

export const canonicalOutcome = (input: string): Outcome => {
  let url: URL;
  try {
    url = new URL(input);
  } catch (_) {
    return rejected("invalid-post");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return rejected("invalid-post");
  if (url.username || url.password) return rejected("invalid-post");

  const family = hostFamily(normaliseHost(url));
  if (!family) return { type: "url", url: stripTrackingParams(input) };
  if (family === "instagram-mirror") return rejected("instagram-mirror");
  if (url.port) return rejected("invalid-post");

  if (family === "x") {
    const post = parseXPost(url);
    if (post) return { type: "url", url: canonicalXUrl(post) };
    return looksLikeXPost(url.pathname) ? rejected("invalid-post") : withoutQueryOrFragment(url);
  }

  const share = parseInstagramShare(url);
  if (share) return { type: "share", share };
  const post = parseInstagramPost(url);
  if (post) return { type: "url", url: canonicalInstagramUrl(post) };
  return looksLikeInstagramPost(url.pathname) ? rejected("invalid-post") : withoutQueryOrFragment(url);
};

export const canonicaliseUrl = async (
  input: string,
  resolveShare: ShareResolver = resolveInstagramShare
): Promise<CanonicalResult> => {
  const outcome = canonicalOutcome(input);
  if (outcome.type === "url") return { ok: true, url: outcome.url };
  if (outcome.type === "reject") return { ok: false, reason: outcome.reason };
  const resolved = await resolveShare(outcome.share);
  return resolved ? { ok: true, url: resolved } : { ok: false, reason: "share-unresolved" };
};
