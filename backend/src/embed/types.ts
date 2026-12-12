export type Platform = "instagram" | "x" | "tiktok" | "youtube";

export interface PostRef {
  platform: Platform;
  id: string;
  handle?: string;
}

export interface EmbedVideo {
  url: string;
  width: number;
  height: number;
}

export interface EmbedData {
  platform: Platform;
  title: string;
  description: string;
  image?: string;
  video?: EmbedVideo;
}

export type StoredEmbed = EmbedData | null;

export interface LinkRecord {
  fullURL: string;
  videoUrl?: string;
  videoWidth?: number;
  videoHeight?: number;
  imageUrl?: string;
  embed?: StoredEmbed;
  embedExpiresAt?: number;
}

export interface EmbedDeps {
  loadLink(code: string): Promise<LinkRecord | undefined>;
  saveEmbed(code: string, embed: StoredEmbed, expiresAtSeconds: number): Promise<void>;
  consumeFetchBudget(nowMs: number): Promise<boolean>;
  fetch: typeof fetch;
  nowMs(): number;
  timeoutMs: number;
}

export type CrawlerResponse =
  | { kind: "html"; html: string; fullURL: string; mediaUrl?: string; playerPage: boolean; platform: Platform }
  | { kind: "redirect"; url: string | undefined };
