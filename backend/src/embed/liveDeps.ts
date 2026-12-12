import { consumeFetchBudget } from "./fetchBudget";
import { EmbedDeps } from "./types";
import { getLinkForCrawler, saveEmbed } from "../shortUrls";

export const FETCH_TIMEOUT_MS = 3000;

export const liveEmbedDeps: EmbedDeps = {
  loadLink: getLinkForCrawler,
  saveEmbed,
  consumeFetchBudget,
  fetch: (input, init) => fetch(input, init),
  nowMs: () => Date.now(),
  timeoutMs: FETCH_TIMEOUT_MS,
};
