import { sha256Hex } from "./api";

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
