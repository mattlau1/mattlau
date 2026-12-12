import { canonicalOutcome } from "./canonicalUrl";
import { ShareResolver, resolveInstagramShare } from "./resolveShare";

export interface StoredLink {
  code: string;
  fullURL: string;
}

export interface LinkStore {
  scan: (visit: (link: StoredLink) => Promise<void>) => Promise<void>;
  replaceUrl: (code: string, oldURL: string, newURL: string) => Promise<boolean>;
}

export interface ScrubOptions {
  apply: boolean;
  resolveShares?: boolean;
  resolveShare?: ShareResolver;
}

export interface ScrubReport {
  scanned: number;
  unchanged: number;
  wouldChange: number;
  changed: number;
  shareLinks: number;
  sharesResolved: number;
  sharesFlagged: number;
  rejected: number;
  conflicts: number;
}

const emptyReport = (): ScrubReport => ({
  scanned: 0,
  unchanged: 0,
  wouldChange: 0,
  changed: 0,
  shareLinks: 0,
  sharesResolved: 0,
  sharesFlagged: 0,
  rejected: 0,
  conflicts: 0,
});

export const scrubStoredUrls = async (store: LinkStore, options: ScrubOptions): Promise<ScrubReport> => {
  const report = emptyReport();
  const resolveShare = options.resolveShare ?? resolveInstagramShare;

  const rewrite = async (link: StoredLink, newURL: string) => {
    if (!options.apply) return false;
    if (await store.replaceUrl(link.code, link.fullURL, newURL)) {
      report.changed++;
      return true;
    }
    report.conflicts++;
    return false;
  };

  await store.scan(async (link) => {
    report.scanned++;
    const outcome = canonicalOutcome(link.fullURL);

    if (outcome.type === "reject") {
      report.rejected++;
      return;
    }

    if (outcome.type === "share") {
      report.shareLinks++;
      const resolved = options.apply && options.resolveShares ? await resolveShare(outcome.share) : undefined;
      if (resolved && (await rewrite(link, resolved))) report.sharesResolved++;
      else report.sharesFlagged++;
      return;
    }

    if (outcome.url === link.fullURL) {
      report.unchanged++;
      return;
    }
    report.wouldChange++;
    await rewrite(link, outcome.url);
  });

  return report;
};
