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
  "console.log(`Listening on ${port}`)",
  "console.warn(`Kill switch engaged: reserved concurrency of ${functionName} set to 0`)",
];

test("backend logging never prints user-supplied URLs, query strings or whole error objects", () => {
  const logLines = sourceFiles(new URL("../src", import.meta.url).pathname)
    .flatMap((file) => readFileSync(file, "utf8").split("\n"))
    .filter((line) => /\bconsole\.\w+\(/.test(line))
    .map((line) => line.trim());
  for (const line of logLines) {
    assert.ok(ALLOWED_LOG_LINES.some((allowed) => line.includes(allowed)), `Unreviewed log line: ${line}. Log only fixed text and error names, never request data.`);
  }
});
