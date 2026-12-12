import { dynamoLinkStore } from "../dist/linkStore.js";
import { scrubStoredUrls } from "../dist/scrubStoredUrls.js";

const args = new Set(process.argv.slice(2));
const known = new Set(["--apply", "--resolve-shares"]);
const unknown = [...args].filter((a) => !known.has(a));
if (unknown.length) {
  console.error("Usage: node scripts/scrub-stored-urls.mjs [--apply] [--resolve-shares]");
  process.exit(2);
}

const apply = args.has("--apply");
const resolveShares = args.has("--resolve-shares");
if (resolveShares && !apply) {
  console.error("--resolve-shares needs --apply");
  process.exit(2);
}

const report = await scrubStoredUrls(dynamoLinkStore(), { apply, resolveShares });
console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", ...report }, null, 2));
