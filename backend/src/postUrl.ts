export type InstagramKind = "p" | "reel" | "tv";

export interface XPostRef {
  platform: "x";
  id: string;
}

export interface InstagramPostRef {
  platform: "instagram";
  kind: InstagramKind;
  id: string;
}

export interface InstagramShareRef {
  kind?: "p" | "reel";
  code: string;
}

export type HostFamily = "x" | "instagram" | "instagram-mirror";

const X_BASES = ["x.com", "twitter.com"];
const X_MIRROR_BASES = ["fxtwitter.com", "fixupx.com", "twittpr.com", "vxtwitter.com", "fixvx.com"];
const INSTAGRAM_BASES = ["instagram.com", "instagr.am"];
const INSTAGRAM_MIRROR_BASES = ["ddinstagram.com", "kkinstagram.com", "vxinstagram.com", "instagramez.com"];

const escapeDots = (hosts: string[]) => hosts.map((h) => h.replace(/\./g, "\\."));

const X_ACCEPTED_HOST = new RegExp(
  `^(?:(?:www|m|mobile)\\.)?(?:${escapeDots(X_BASES).join("|")})$|^(?:[dgt]\\.)?(?:${escapeDots(X_MIRROR_BASES).join("|")})$`
);
const INSTAGRAM_ACCEPTED_HOST = /^(?:(?:www|m)\.)?instagram\.com$|^instagr\.am$/;
const INSTAGRAM_SHARE_HOST = /^(?:www\.)?instagram\.com$/;

const isOrSubdomainOf = (host: string, base: string) => host === base || host.endsWith(`.${base}`);

export const normaliseHost = (url: URL) => url.hostname.toLowerCase().replace(/\.$/, "");

export const hostFamily = (host: string): HostFamily | undefined => {
  if ([...X_BASES, ...X_MIRROR_BASES].some((b) => isOrSubdomainOf(host, b))) return "x";
  if (INSTAGRAM_MIRROR_BASES.some((b) => isOrSubdomainOf(host, b))) return "instagram-mirror";
  if (INSTAGRAM_BASES.some((b) => isOrSubdomainOf(host, b))) return "instagram";
  return undefined;
};

const X_PATH = /^\/(?:i\/web|i|[A-Za-z0-9_]{1,15})\/(?:status|statuses)\/([1-9][0-9]{0,18})(?:\/.*)?$/;
const X_POST_LOOKING = /\/(?:status|statuses)(?:\/|$)/i;

const INSTAGRAM_PATH =
  /^\/(?:(?!share\/)[A-Za-z0-9._]{1,30}\/)?(p|reel|reels|tv)\/(?!audio(?:\/|$))([A-Za-z0-9_-]{5,30})(?:\/c\/[0-9]+(?:\/r\/[0-9]+)?|\/[0-9]+)?\/?$/;
const INSTAGRAM_SHARE_PATH = /^\/share\/(?:(p|reel)\/)?([A-Za-z0-9_-]{5,30})\/?$/;
const INSTAGRAM_POST_LOOKING = /^\/(?:[^/]+\/)?(?:p|reels?|tv|share)(?:\/|$)/i;

const hasUserinfoOrPort = (url: URL) => !!(url.username || url.password || url.port);

export const parseXPost = (url: URL): XPostRef | undefined => {
  if (hasUserinfoOrPort(url) || !X_ACCEPTED_HOST.test(normaliseHost(url))) return undefined;
  const match = X_PATH.exec(url.pathname);
  return match ? { platform: "x", id: match[1] } : undefined;
};

export const parseInstagramPost = (url: URL): InstagramPostRef | undefined => {
  if (hasUserinfoOrPort(url) || !INSTAGRAM_ACCEPTED_HOST.test(normaliseHost(url))) return undefined;
  const match = INSTAGRAM_PATH.exec(url.pathname);
  if (!match) return undefined;
  const kind = match[1] === "reels" ? "reel" : (match[1] as InstagramKind);
  return { platform: "instagram", kind, id: match[2] };
};

export const parseInstagramShare = (url: URL): InstagramShareRef | undefined => {
  if (hasUserinfoOrPort(url) || !INSTAGRAM_SHARE_HOST.test(normaliseHost(url))) return undefined;
  const match = INSTAGRAM_SHARE_PATH.exec(url.pathname);
  return match ? { kind: match[1] as "p" | "reel" | undefined, code: match[2] } : undefined;
};

export const looksLikeXPost = (pathname: string) => X_POST_LOOKING.test(pathname);
export const looksLikeInstagramPost = (pathname: string) => INSTAGRAM_POST_LOOKING.test(pathname);

export const canonicalXUrl = (post: XPostRef) => `https://x.com/i/status/${post.id}`;
export const canonicalInstagramUrl = (post: InstagramPostRef) =>
  `https://www.instagram.com/${post.kind}/${post.id}/`;
