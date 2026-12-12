const hostMatches = (host: string, suffixes: string[]) =>
  suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));

export const acceptMediaUrl = (value: unknown, hostSuffixes: string[]) => {
  if (typeof value !== "string" || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    return hostMatches(url.hostname.toLowerCase(), hostSuffixes) ? url.toString() : undefined;
  } catch (_) {
    return undefined;
  }
};

export const acceptDimension = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 && value < 10000
    ? Math.round(value)
    : fallback;
