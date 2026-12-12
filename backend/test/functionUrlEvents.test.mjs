import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

let handler;

before(() => {
  process.env.AWS_LAMBDA_FUNCTION_NAME = "test";
  process.env.AWS_REGION = "ap-southeast-2";
  handler = createRequire(import.meta.url)("../dist/app.js").handler;
});

const functionUrlEvent = (method, rawPath, body) => ({
  version: "2.0",
  routeKey: "$default",
  rawPath,
  rawQueryString: "",
  headers: {
    host: "abc.lambda-url.ap-southeast-2.on.aws",
    "content-type": "application/json",
    "user-agent": "Mozilla/5.0",
    "cloudfront-viewer-address": "198.51.100.10:46532",
  },
  requestContext: {
    http: { method, path: rawPath, protocol: "HTTP/1.1", sourceIp: "130.176.0.1", userAgent: "Amazon CloudFront" },
    requestId: "r1",
  },
  body: body === undefined ? undefined : JSON.stringify(body),
  isBase64Encoded: false,
});

test("GET /r/:code with an invalid code redirects to the site over a Function URL event", async () => {
  const res = await handler(functionUrlEvent("GET", "/r/bad!code"), {});
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, "https://www.mattlau.dev");
});

test("GET / answers over a Function URL event", async () => {
  const res = await handler(functionUrlEvent("GET", "/"), {});
  assert.equal(res.statusCode, 200);
});

test("POST /shorten rejects an invalid URL before touching DynamoDB", async () => {
  const res = await handler(functionUrlEvent("POST", "/shorten", { fullURL: "not a url" }), {});
  assert.equal(res.statusCode, 400);
});

test("unknown paths are 404", async () => {
  const res = await handler(functionUrlEvent("GET", "/nope"), {});
  assert.equal(res.statusCode, 404);
});

test("every response is uncacheable, including 404s, /clicks, the welcome route and 400s", async () => {
  const responses = [
    await handler(functionUrlEvent("GET", "/nope"), {}),
    await handler(functionUrlEvent("GET", "/clicks/bad!code"), {}),
    await handler(functionUrlEvent("GET", "/"), {}),
    await handler(functionUrlEvent("POST", "/shorten", { fullURL: "not a url" }), {}),
    await handler(functionUrlEvent("GET", "/r/bad!code"), {}),
  ];
  assert.deepEqual(
    responses.map((r) => r.headers["cache-control"]),
    responses.map(() => "no-store")
  );
});
