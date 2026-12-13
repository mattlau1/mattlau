import { consumeFetchBudget, consumeStatusBudget, consumeWaitBudget } from "./fetchBudget";
import { LIVE_WAIT_TIMING, realSleep } from "../pendingLink";
import { EmbedDeps } from "./types";
import { getLinkForCrawler, saveEmbed } from "../shortUrls";

export const FETCH_TIMEOUT_MS = 3000;

export const liveEmbedDeps: EmbedDeps = {
  loadLink: getLinkForCrawler,
  saveEmbed,
  consumeFetchBudget,
  consumeStatusBudget,
  consumeWaitBudget,
  sleep: realSleep,
  waitTiming: LIVE_WAIT_TIMING,
  fetch: (input, init) => fetch(input, init),
  nowMs: () => Date.now(),
  timeoutMs: FETCH_TIMEOUT_MS,
};
