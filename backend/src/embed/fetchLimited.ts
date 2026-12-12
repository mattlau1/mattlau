export const MAX_RESPONSE_BYTES = 1024 * 1024;

export interface LimitedFetchOptions {
  fetch: typeof fetch;
  timeoutMs: number;
  headers: Record<string, string>;
}

export const fetchLimitedText = async (url: string, options: LimitedFetchOptions) => {
  const response = await options.fetch(url, {
    method: "GET",
    headers: options.headers,
    redirect: "manual",
    signal: AbortSignal.timeout(options.timeoutMs),
  });
  if (response.status !== 200 || !response.body) return undefined;

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
};
