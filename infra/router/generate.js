const fs = require("fs");
const path = require("path");

const FUNCTION_SIZE_LIMIT_BYTES = 10 * 1024;
const RESERVED_ROUTES = ["about", "shorten", "projects", "static", "docs", "unavailable"];
const ROUTER_SOURCE = path.join(__dirname, "router.js");
const PAGES_LINE = "const PAGES = [];";
const ASSETS_LINE = "const ASSETS = {};";

const listFiles = (directory, prefix = "") =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(path.join(directory, entry.name), `${prefix}${entry.name}/`)
      : [`/${prefix}${entry.name}`]
  );

const generate = (assetPaths) => {
  const assets = Object.fromEntries([...assetPaths].sort().map((assetPath) => [assetPath, 1]));
  const source = fs.readFileSync(ROUTER_SOURCE, "utf8");
  if (!source.includes(PAGES_LINE) || !source.includes(ASSETS_LINE)) {
    throw new Error("router.js lost its PAGES or ASSETS placeholder line");
  }
  const code = source
    .replace(PAGES_LINE, `const PAGES = ${JSON.stringify(RESERVED_ROUTES)};`)
    .replace(ASSETS_LINE, `const ASSETS = ${JSON.stringify(assets)};`);
  const size = Buffer.byteLength(code, "utf8");
  if (size > FUNCTION_SIZE_LIMIT_BYTES) {
    throw new Error(
      `router function is ${size} bytes, over the ${FUNCTION_SIZE_LIMIT_BYTES} byte CloudFront Functions limit: ` +
        "drop files from the build (for example source maps) or move the allowlist to a KeyValueStore"
    );
  }
  return code;
};

if (require.main === module) {
  const [buildDirectory, outputFile] = process.argv.slice(2);
  if (!buildDirectory || !outputFile) {
    console.error("usage: node generate.js <build-directory> <output-file>");
    process.exit(2);
  }
  const code = generate(listFiles(buildDirectory));
  fs.writeFileSync(outputFile, code);
  console.log(`wrote ${outputFile}: ${Buffer.byteLength(code, "utf8")} bytes`);
}

module.exports = { generate, listFiles, FUNCTION_SIZE_LIMIT_BYTES };
