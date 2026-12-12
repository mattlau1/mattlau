import { canonicalInstagramUrl, InstagramShareRef, parseInstagramPost } from "./postUrl";

const REDIRECT_STATUSES = new Set([301, 302, 307, 308]);
const POST_HOSTS = new Set(["instagram.com", "www.instagram.com"]);
const GENERIC_USER_AGENT = "Mozilla/5.0 (compatible; link-resolver)";

export const SHARE_TIMEOUT_MS = 3000;

export interface ShareResolverOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export type ShareResolver = (share: InstagramShareRef) => Promise<string | undefined>;

export const resolveInstagramShare = async (
  share: InstagramShareRef,
  options: ShareResolverOptions = {}
): Promise<string | undefined> => {
  const fetchImpl = options.fetch ?? fetch;
  const path = share.kind ? `${share.kind}/${share.code}` : share.code;
  const shareUrl = `https://www.instagram.com/share/${path}`;
  try {
    const response = await fetchImpl(shareUrl, {
      method: "GET",
      headers: { "user-agent": GENERIC_USER_AGENT },
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs ?? SHARE_TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => undefined);
    if (!REDIRECT_STATUSES.has(response.status)) return undefined;

    const location = response.headers.get("location");
    if (!location) return undefined;
    const target = new URL(location, response.url || shareUrl);
    if (target.protocol !== "https:" || !POST_HOSTS.has(target.hostname.toLowerCase())) return undefined;

    const post = parseInstagramPost(target);
    return post ? canonicalInstagramUrl(post) : undefined;
  } catch (_) {
    return undefined;
  }
};
