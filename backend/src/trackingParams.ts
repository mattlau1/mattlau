const DENIED_PARAMS = new Set([
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "dclid",
  "msclkid",
  "twclid",
  "ttclid",
  "yclid",
  "igsh",
  "igshid",
  "si",
  "mc_eid",
  "mc_cid",
  "mkt_tok",
  "_hsenc",
  "_hsmi",
]);

const paramName = (pair: string) => {
  const raw = pair.split("=")[0].replace(/\+/g, " ");
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch (_) {
    return raw.toLowerCase();
  }
};

const isTrackingParam = (name: string) => name.startsWith("utm_") || DENIED_PARAMS.has(name);

export const stripTrackingParams = (input: string) => {
  const hashAt = input.indexOf("#");
  const fragment = hashAt === -1 ? "" : input.slice(hashAt);
  const beforeFragment = hashAt === -1 ? input : input.slice(0, hashAt);
  const queryAt = beforeFragment.indexOf("?");
  if (queryAt === -1) return input;

  const base = beforeFragment.slice(0, queryAt);
  const kept = beforeFragment
    .slice(queryAt + 1)
    .split("&")
    .filter((pair) => pair && !isTrackingParam(paramName(pair)));
  return `${base}${kept.length ? `?${kept.join("&")}` : ""}${fragment}`;
};
