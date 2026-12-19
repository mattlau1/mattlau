export const MAX_SIGNED_MEDIA_URL_CHARS = 2048;

const MEDIA_HOST_SUFFIXES = [".cdninstagram.com", ".fbcdn.net"];
const HEX_EXPIRY = /^[0-9a-f]{8}$/i;
export const MAX_EXPIRY_HORIZON_SECONDS = 90 * 24 * 60 * 60;
export const MAX_VIDEO_DIMENSION = 4096;

export type SignedMediaUrlRejection =
  | "not-a-string"
  | "too-long"
  | "invalid-url"
  | "not-https"
  | "host-not-allowed"
  | "expiry-invalid"
  | "expired"
  | "expiry-too-far";

export interface AcceptedMediaUrl {
  url: string;
  expiresAt: number;
  width?: number;
  height?: number;
  xTitle?: string;
  xDescription?: string;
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
  if (host.split(".").some((label) => label === "")) return reject("host-not-allowed");
  if (!MEDIA_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length)) {
    return reject("host-not-allowed");
  }
  const expiry = url.searchParams.getAll("oe");
  if (expiry.length !== 1 || !HEX_EXPIRY.test(expiry[0])) return reject("expiry-invalid");
  const expiresAt = parseInt(expiry[0], 16);
  if (expiresAt <= nowSeconds) return reject("expired");
  if (expiresAt > nowSeconds + MAX_EXPIRY_HORIZON_SECONDS) return reject("expiry-too-far");
  return { ok: true, media: { url: url.toString(), expiresAt } };
};

export type MediaKind = "video" | "image";

export interface RequestedMedia {
  video?: AcceptedMediaUrl;
  image?: AcceptedMediaUrl;
}

const acceptDimension = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_VIDEO_DIMENSION ? value : undefined;

export const acceptVideoDimensions = (width: unknown, height: unknown) => {
  const w = acceptDimension(width);
  const h = acceptDimension(height);
  return w !== undefined && h !== undefined ? { width: w, height: h } : undefined;
};

export const acceptXMediaUrl = (value: unknown, kind: MediaKind, nowSeconds: number): SignedMediaUrlResult => {
  if (typeof value !== "string") return reject("not-a-string");
  if (value.length > MAX_SIGNED_MEDIA_URL_CHARS) return reject("too-long");
  let url: URL;
  try { url = new URL(value); } catch (_) { return reject("invalid-url"); }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return reject("not-https");
  const allowed = kind === "video" ? url.hostname === "video.twimg.com" && url.pathname.endsWith(".mp4") : url.hostname === "pbs.twimg.com";
  if (!allowed) return reject("host-not-allowed");
  return { ok: true, media: { url: url.toString(), expiresAt: nowSeconds + MAX_EXPIRY_HORIZON_SECONDS } };
};
