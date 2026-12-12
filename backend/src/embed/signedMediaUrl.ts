export const MAX_SIGNED_MEDIA_URL_CHARS = 2048;

const MEDIA_HOST_SUFFIXES = [".cdninstagram.com", ".fbcdn.net"];
const HEX_EXPIRY = /^[0-9a-f]{1,10}$/i;

export type SignedMediaUrlRejection =
  | "not-a-string"
  | "too-long"
  | "invalid-url"
  | "not-https"
  | "host-not-allowed"
  | "expiry-invalid"
  | "expired";

export interface AcceptedMediaUrl {
  url: string;
  expiresAt: number;
}

export type SignedMediaUrlResult = { ok: true; media: AcceptedMediaUrl } | { ok: false; reason: SignedMediaUrlRejection };

const reject = (reason: SignedMediaUrlRejection): SignedMediaUrlResult => ({ ok: false, reason });

export const acceptSignedMediaUrl = (value: unknown, nowSeconds: number): SignedMediaUrlResult => {
  if (typeof value !== "string") return reject("not-a-string");
  if (value.length > MAX_SIGNED_MEDIA_URL_CHARS) return reject("too-long");
  let url: URL;
  try {
    url = new URL(value);
  } catch (_) {
    return reject("invalid-url");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return reject("not-https");
  const host = url.hostname.toLowerCase();
  if (!MEDIA_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length)) {
    return reject("host-not-allowed");
  }
  const expiry = url.searchParams.getAll("oe");
  if (expiry.length !== 1 || !HEX_EXPIRY.test(expiry[0])) return reject("expiry-invalid");
  const expiresAt = parseInt(expiry[0], 16);
  if (expiresAt <= nowSeconds) return reject("expired");
  return { ok: true, media: { url: url.toString(), expiresAt } };
};

export type MediaKind = "video" | "image";

export interface RequestedMedia {
  video?: AcceptedMediaUrl;
  image?: AcceptedMediaUrl;
}
