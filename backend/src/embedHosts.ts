const EMBED_HOSTS: Record<string, string> = {
  "instagram.com": "kkinstagram.com",
  "www.instagram.com": "kkinstagram.com",
};

export const toEmbedFriendlyURL = (fullURL: string) => {
  let url: URL;
  try {
    url = new URL(fullURL);
  } catch (_) {
    return fullURL;
  }
  const embedHost = EMBED_HOSTS[url.hostname.toLowerCase()];
  if (!embedHost) return fullURL;
  url.hostname = embedHost;
  return url.toString();
};
