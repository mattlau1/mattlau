import { describeApiError, sha256Hex } from "./api";

describe("sha256Hex", () => {
  it("hashes the empty string", async () => {
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("matches the FIPS 180 vector for abc", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("hashes multi-byte UTF-8 by its bytes", async () => {
    expect(await sha256Hex("é")).toBe("4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c");
  });
});

describe("postJson", () => {
  it("sends a payload hash matching the exact body bytes", async () => {
    const axios = require("axios");
    const post = jest.spyOn(axios, "post").mockResolvedValue({ data: {} });
    const { postJson } = require("./api");
    await postJson("/shorten", { url: "https://example.com/é" });
    const [, body, config] = post.mock.calls[0];
    expect(typeof body).toBe("string");
    expect(config.headers["Content-Type"]).toBe("application/json");
    expect(config.headers["x-amz-content-sha256"]).toBe(await sha256Hex(body));
    post.mockRestore();
  });
});

describe("describeApiError", () => {
  it("keeps the per-IP 429 as a wait message", () => {
    expect(describeApiError(429, "x").title).toBe("Too many requests");
  });

  it("reports a 503 or a missing response as the service being unavailable", () => {
    expect(describeApiError(503, "x").title).toBe("Service temporarily unavailable");
    expect(describeApiError(undefined, "x").title).toBe("Service temporarily unavailable");
  });

  it("uses the fallback for other statuses", () => {
    expect(describeApiError(500, "fallback")).toEqual({ title: "Something went wrong", desc: "fallback" });
  });
});
