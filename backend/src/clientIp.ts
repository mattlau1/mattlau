import { isIP } from "node:net";

type Headers = Record<string, string | string[] | undefined>;

const VIEWER_ADDRESS_HEADER = "cloudfront-viewer-address";
const FORWARDED_FOR_HEADER = "x-forwarded-for";

const headerValue = (headers: Headers, name: string) => {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
};

const withoutPort = (address: string) => {
  const trimmed = address.trim();
  if (trimmed.startsWith("[")) return trimmed.slice(1, trimmed.indexOf("]"));
  const colons = trimmed.split(":").length - 1;
  if (colons === 1) return trimmed.slice(0, trimmed.indexOf(":"));
  if (colons > 1 && isIP(trimmed) === 0) return trimmed.slice(0, trimmed.lastIndexOf(":"));
  return trimmed;
};

const ipv6Prefix64 = (ip: string) => {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  const [head, tail] = ip.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const filler = tail === undefined ? [] : Array(Math.max(0, 8 - front.length - back.length)).fill("0");
  const groups = [...front, ...filler, ...back];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
};

const normalise = (candidate: string | undefined) => {
  if (!candidate) return undefined;
  const ip = withoutPort(candidate);
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version === 6) return ipv6Prefix64(ip);
  return undefined;
};

export const clientIp = (headers: Headers, socketAddress?: string) => {
  const viewer = normalise(headerValue(headers, VIEWER_ADDRESS_HEADER));
  if (viewer) return viewer;
  const forwarded = normalise(headerValue(headers, FORWARDED_FOR_HEADER)?.split(",")[0]);
  if (forwarded) return forwarded;
  return normalise(socketAddress) || "unknown";
};
