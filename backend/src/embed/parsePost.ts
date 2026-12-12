import { parseInstagramPost, parseXPost } from "../postUrl";
import { PostRef } from "./types";

const TIKTOK_HOSTS = new Set(["tiktok.com", "www.tiktok.com"]);

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_PATH = /^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})\/?$/;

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
  const instagram = parseInstagramPost(url);
  if (instagram) return { platform: "instagram", id: instagram.id };
  const x = parseXPost(url);
  if (x) return { platform: "x", id: x.id };
  if (TIKTOK_HOSTS.has(host)) {
    const match = TIKTOK_PATH.exec(url.pathname);
    return match ? { platform: "tiktok", handle: match[1], id: match[2] } : undefined;
  }
  return undefined;
};
