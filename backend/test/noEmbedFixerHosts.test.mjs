import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const FIXER_HOSTS =
  /\b(kkinstagram|ddinstagram|instagramez|instafix|fxtwitter|fixupx|vxtwitter|fixvx|twittpr|vxtiktok|tnktok|tiktxk|tfxktok|rxddit|vxreddit|fxbsky|bskyx)\b/i;

const MIRROR_INPUT_NORMALISER = "postUrl.ts";

const sourceFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });

test("link previews are built by this backend, never by third-party embed-fixer sites", () => {
  const offenders = sourceFiles(new URL("../src", import.meta.url).pathname).filter((file) =>
    !file.endsWith(MIRROR_INPUT_NORMALISER) && FIXER_HOSTS.test(readFileSync(file, "utf8"))
  );
  assert.deepEqual(
    offenders,
    [],
    "Third-party embed fixers are unreliable and the owner rejected them: fetch the post data in this backend and serve og: tags instead."
  );
});
