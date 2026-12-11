export const MAX_URL_BYTES = 2048;

const BLOCKED_HOSTS = new Set(
  ["mattlau.dev", "www.mattlau.dev", ...(process.env.BLOCKED_HOSTS || "").split(",")]
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
);

export const isValidURL = (input: unknown, ownHost?: string) => {
  if (typeof input !== "string" || Buffer.byteLength(input) > MAX_URL_BYTES) return false;

  let url: URL;
  try {
    url = new URL(input);
  } catch (_) {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (BLOCKED_HOSTS.has(host)) return false;
  if (ownHost && host === ownHost.toLowerCase().split(":")[0]) return false;
  if (/\.execute-api\.[a-z0-9-]+\.amazonaws\.com$/.test(host)) return false;

  return true;
};
