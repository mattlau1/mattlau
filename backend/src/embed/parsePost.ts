import { PostRef } from "./types";

const INSTAGRAM_HOSTS = new Set(["instagram.com", "www.instagram.com"]);
const X_HOSTS = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const TIKTOK_HOSTS = new Set(["tiktok.com", "www.tiktok.com"]);

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_PATH = /^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})\/?$/;

const INSTAGRAM_PATH = /^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,30})\/?$/;
const X_PATH = /^\/(?:[A-Za-z0-9_]{1,15}|i)\/status\/([0-9]{1,20})\/?$/;
const TIKTOK_PATH = /^\/@([A-Za-z0-9._]{1,64})\/video\/([0-9]{1,25})\/?$/;

export const parsePost = (fullURL: string): PostRef | undefined => {
  let url: URL;
  try {
    url = new URL(fullURL);
  } catch (_) {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.username || url.password || url.port) return undefined;

  const host = url.hostname.toLowerCase();

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).replace(/\/$/, "");
    return YOUTUBE_ID.test(id) ? { platform: "youtube", id } : undefined;
  }
  if (YOUTUBE_HOSTS.has(host)) {
    const id = url.pathname === "/watch" ? url.searchParams.get("v") : YOUTUBE_PATH.exec(url.pathname)?.[1];
    return id && YOUTUBE_ID.test(id) ? { platform: "youtube", id } : undefined;
  }
  if (INSTAGRAM_HOSTS.has(host)) {
    const match = INSTAGRAM_PATH.exec(url.pathname);
    return match ? { platform: "instagram", id: match[1] } : undefined;
  }
  if (X_HOSTS.has(host)) {
    const match = X_PATH.exec(url.pathname);
    return match ? { platform: "x", id: match[1] } : undefined;
  }
  if (TIKTOK_HOSTS.has(host)) {
    const match = TIKTOK_PATH.exec(url.pathname);
    return match ? { platform: "tiktok", handle: match[1], id: match[2] } : undefined;
  }
  return undefined;
};
