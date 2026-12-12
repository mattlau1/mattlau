import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const sourceFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });

const ALLOWED_LOG_LINES = [
  'console.error("Unhandled error", err?.name)',
  'console.error("saveEmbed failed", e?.name)',
  'console.warn("media url ignored", field, "not-instagram")',
  'console.warn("media url ignored", field, result.reason)',
  'console.error("media url save failed", e?.name)',
  "console.error(label, e?.name)",
  'console.warn("reserved code ignored", "not-bot")',
  'console.warn("media pending ignored", "no-code")',
  'console.warn("crawler served before link finished", crawlerResponse.kind)',
  "console.log(`Listening on ${port}`)",
  'console.error("Usage: node scripts/scrub-stored-urls.mjs [--apply] [--resolve-shares]")',
  'console.error("--resolve-shares needs --apply")',
  'console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", ...report }, null, 2))',
  "console.warn(`Kill switch engaged: reserved concurrency of ${functionName} set to 0`)",
];

test("backend logging never prints user-supplied URLs, query strings or whole error objects", () => {
  const roots = ["../src", "../scripts"].map((dir) => new URL(dir, import.meta.url).pathname);
  const logLines = roots
    .flatMap(sourceFiles)
    .flatMap((file) => readFileSync(file, "utf8").split("\n"))
    .filter((line) => /\bconsole\s*(?:\.\w+|\[)|process\.(?:stdout|stderr)\.write/.test(line))
    .map((line) => line.trim());
  for (const line of logLines) {
    assert.ok(ALLOWED_LOG_LINES.some((allowed) => line.includes(allowed)), `Unreviewed log line: ${line}. Log only fixed text and error names, never request data.`);
  }
});
