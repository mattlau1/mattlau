export const MAX_URL_LENGTH = 2048;

// Hosts that must never be a short-link target: they would create redirect loops
// (each hop is a billed request) or let a short link point at another short link.
const BLOCKED_HOSTS = new Set(
  ["mattlau.dev", "www.mattlau.dev", ...(process.env.BLOCKED_HOSTS || "").split(",")]
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
);

export const isValidURL = (input: unknown, ownHost?: string) => {
  if (typeof input !== "string" || input.length > MAX_URL_LENGTH) return false;

  let url: URL;
  try {
    url = new URL(input);
  } catch (_) {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  // user:pass@host is a classic phishing disguise and never needed here
  if (url.username || url.password) return false;

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (BLOCKED_HOSTS.has(host)) return false;
  if (ownHost && host === ownHost.toLowerCase().split(":")[0]) return false;
  // the backend's own API Gateway URL
  if (/\.execute-api\.[a-z0-9-]+\.amazonaws\.com$/.test(host)) return false;

  return true;
};
