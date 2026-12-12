const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { generate, listFiles, FUNCTION_SIZE_LIMIT_BYTES } = require("../router/generate");

const REPO = path.join(__dirname, "..", "..");
const CRAWLER = "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)";
const HUMAN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";
const IMPORT_LINE = "import cf from 'cloudfront';";
const MAIN_JS = "/static/js/main.1a2b3c4d.js";
const REAL_PDF = fs
  .readdirSync(path.join(REPO, "frontend", "public", "docs"))
  .find((name) => name.endsWith(".pdf"));

const buildRouter = (assetPaths) => {
  const origins = [];
  const code = generate(assetPaths);
  const factory = new Function("cf", `${code.replace(IMPORT_LINE, "")}\nreturn handler;`);
  const handler = factory({ selectRequestOriginById: (id) => origins.push(id) });
  return {
    origins,
    route: (uri, { method = "GET", ua = HUMAN } = {}) =>
      handler({ request: { uri, method, headers: { "user-agent": { value: ua } }, querystring: {} } }),
  };
};

const fixtureAssets = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "router-build-"));
  for (const file of listFiles(path.join(REPO, "frontend", "public"))) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), "");
  }
  fs.mkdirSync(path.join(dir, "static", "js"), { recursive: true });
  fs.writeFileSync(path.join(dir, MAIN_JS), "");
  return listFiles(dir);
};

const assets = fixtureAssets();
const { route, origins } = buildRouter(assets);

test("static pages and unknown nested paths serve index.html from S3 for every user agent", () => {
  for (const uri of ["/", "/about", "/shorten", "/projects/x", "/a/b/c"]) {
    for (const ua of [HUMAN, CRAWLER]) {
      origins.length = 0;
      const request = route(uri, { ua });
      assert.equal(request.uri, "/index.html", uri);
      assert.deepEqual(origins, ["site"], uri);
    }
  }
});

test("short codes split humans and crawlers onto different origin paths", () => {
  assert.equal(route("/abc123", { ua: HUMAN }).uri, "/r/abc123");
  assert.equal(route("/abc123", { ua: CRAWLER }).uri, "/r/abc123/");
  assert.equal(route("/abc123/", { ua: HUMAN }).uri, "/r/abc123");
  assert.equal(route("/r/abc123", { ua: CRAWLER }).uri, "/r/abc123/");
  assert.equal(route("/r/abc123/", { ua: HUMAN }).uri, "/r/abc123");
  assert.equal(route("/abc123", { ua: "" }).uri, "/r/abc123");
});

test("short code requests never select the S3 origin", () => {
  origins.length = 0;
  route("/abc123", { ua: CRAWLER });
  route("/abc123", { ua: HUMAN });
  assert.deepEqual(origins, []);
});

test("invalid /r/ paths are answered by the function", () => {
  for (const uri of ["/r/", "/r/a/b", "/r/a b", "/r/" + "x".repeat(65)]) {
    assert.equal(route(uri).statusCode, 404, uri);
  }
});

test("api paths go to the backend without the /api prefix", () => {
  assert.equal(route("/api/shorten", { method: "POST" }).uri, "/shorten");
  assert.equal(route("/api/clicks/abc").uri, "/clicks/abc");
  assert.equal(route("/api").uri, "/");
});

test("built assets pass through and everything else with a dot is a 404", () => {
  assert.equal(route(MAIN_JS).uri, MAIN_JS);
  assert.equal(route("/static/js/zzz.js").statusCode, 404);
  assert.equal(route("/abc.").statusCode, 404);
  assert.equal(route("/api/x.json").statusCode, 404);
  assert.equal(route("/__proto__.x").statusCode, 404);
  assert.equal(route("/index.html").uri, "/index.html");
});

test("docs pdfs stay served at the same URLs", () => {
  assert.ok(REAL_PDF);
  assert.equal(route(`/docs/${REAL_PDF}`).uri, `/docs/${REAL_PDF}`);
  assert.equal(route("/docs/nope.pdf").statusCode, 404);
  for (const name of fs.readdirSync(path.join(REPO, "frontend", "public", "docs"))) {
    assert.equal(route(`/docs/${name}`).uri, `/docs/${name}`, name);
  }
});

test("non GET or HEAD requests to S3 paths get 405", () => {
  assert.equal(route(MAIN_JS, { method: "POST" }).statusCode, 405);
  assert.equal(route("/about", { method: "POST" }).statusCode, 405);
  assert.equal(route("/", { method: "PUT" }).statusCode, 405);
  assert.equal(route(MAIN_JS, { method: "HEAD" }).uri, MAIN_JS);
});

test("function bodies for the real assets stay under the CloudFront Functions size limit", () => {
  assert.ok(Buffer.byteLength(generate(assets)) < FUNCTION_SIZE_LIMIT_BYTES);
  const tooMany = Array.from({ length: 400 }, (_, i) => `/static/media/file-${i}.0123456789abcdef.png`);
  assert.throws(() => generate(tooMany), /10240 byte/);
});

test("the template FunctionCode equals the generator output for an empty allowlist", () => {
  const template = fs.readFileSync(path.join(REPO, "infra", "site.yaml"), "utf8");
  const lines = template.split("\n");
  const start = lines.findIndex((line) => line === "      FunctionCode: |") + 1;
  const block = [];
  for (let i = start; i < lines.length && (lines[i] === "" || lines[i].startsWith("        ")); i += 1) {
    block.push(lines[i].startsWith("        ") ? lines[i].slice(8) : "");
  }
  assert.equal(block.join("\n").trimEnd(), generate([]).trimEnd());
});

test("the router crawler regex is identical to the backend one", () => {
  const backend = fs.readFileSync(path.join(REPO, "backend", "src", "routes", "redirect.ts"), "utf8");
  const router = fs.readFileSync(path.join(REPO, "infra", "router", "router.js"), "utf8");
  const pattern = /const CRAWLER_UA =\s*(\/[^\n]*\/[a-z]*);/;
  const fromBackend = backend.match(pattern);
  const fromRouter = router.match(pattern);
  assert.ok(fromBackend && fromRouter);
  assert.equal(fromRouter[1], fromBackend[1]);
});

const UNAVAILABLE_SOURCE = fs.readFileSync(path.join(REPO, "infra", "router", "unavailable.js"), "utf8");
const respondTo = (response, accept) => {
  const handler = new Function(`${UNAVAILABLE_SOURCE}\nreturn handler;`)();
  const headers = accept ? { accept: { value: accept } } : {};
  return handler({ request: { headers }, response });
};
const lambdaThrottle = () => ({ statusCode: 429, headers: { "content-type": { value: "application/json" } } });

test("the Lambda throttle 429 sends browsers to the unavailable page", () => {
  const out = respondTo(lambdaThrottle(), "text/html,application/xhtml+xml,*/*;q=0.8");
  assert.equal(out.statusCode, 302);
  assert.equal(out.headers.location.value, "/unavailable");
  assert.equal(out.headers["cache-control"].value, "no-store");
});

test("the Lambda throttle 429 becomes a 503 with Retry-After for API clients and crawlers", () => {
  for (const accept of ["application/json", "*/*", undefined]) {
    const out = respondTo(lambdaThrottle(), accept);
    assert.equal(out.statusCode, 503);
    assert.equal(out.headers["retry-after"].value, "300");
  }
});

test("the backend per-IP 429 with Retry-After passes through untouched", () => {
  const response = { statusCode: 429, headers: { "retry-after": { value: "60" } } };
  assert.equal(respondTo(response, "text/html"), response);
  assert.equal(respondTo(response, "application/json"), response);
});

test("other statuses pass through untouched", () => {
  for (const statusCode of [200, 302, 404, 503]) {
    const response = { statusCode, headers: {} };
    assert.equal(respondTo(response, "text/html"), response);
  }
});

test("the template UnavailableFunction code equals unavailable.js and runs on the backend behaviour", () => {
  const template = fs.readFileSync(path.join(REPO, "infra", "site.yaml"), "utf8");
  const lines = template.split("\n");
  const start = lines.findIndex((line) => line === "  UnavailableFunction:");
  const codeStart = lines.findIndex((line, i) => i > start && line === "      FunctionCode: |") + 1;
  const block = [];
  for (let i = codeStart; i < lines.length && (lines[i] === "" || lines[i].startsWith("        ")); i += 1) {
    block.push(lines[i].startsWith("        ") ? lines[i].slice(8) : "");
  }
  assert.equal(block.join("\n").trimEnd(), UNAVAILABLE_SOURCE.trimEnd());
  assert.match(template, /EventType: viewer-response\n\s+FunctionARN: !GetAtt UnavailableFunction\.FunctionARN/);
});

test("unavailable is a reserved route so it is never treated as a short code", () => {
  origins.length = 0;
  assert.equal(route("/unavailable").uri, "/index.html");
  assert.deepEqual(origins, ["site"]);
});
