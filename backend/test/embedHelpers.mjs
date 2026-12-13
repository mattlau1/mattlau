import { readFileSync } from "node:fs";

export const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

export const streamOf = (text, chunkBytes = 4096) => {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + chunkBytes));
      offset += chunkBytes;
    },
  });
};

export const okResponse = (text) => ({ status: 200, body: streamOf(text) });

export const makeDeps = (overrides = {}) => {
  const calls = { fetch: [], saved: [], budget: 0, statusBudget: 0 };
  const deps = {
    loadLink: async () => ({ fullURL: "https://www.instagram.com/reel/CuE2WNQs6vH/" }),
    saveEmbed: async (code, embed, expiresAt) => {
      calls.saved.push({ code, embed, expiresAt });
    },
    consumeFetchBudget: async () => {
      calls.budget += 1;
      return true;
    },
    consumeStatusBudget: async () => {
      calls.statusBudget += 1;
      return true;
    },
    fetch: async (url, init) => {
      calls.fetch.push({ url, init });
      return okResponse(fixture("instagram-video-embed.html"));
    },
    nowMs: () => 1_800_000_000_000,
    timeoutMs: 3000,
    ...overrides,
  };
  return { deps, calls };
};
