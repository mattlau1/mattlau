import axios from "axios";

export const API_BASE = process.env.REACT_APP_API || "/api";

export const sha256Hex = async (body: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

export const postJson = async <T>(path: string, data: unknown) => {
  const body = JSON.stringify(data);
  return axios.post<T>(`${API_BASE}${path}`, body, {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-amz-content-sha256": await sha256Hex(body),
    },
  });
};

export const getJson = <T>(path: string) =>
  axios.get<T>(`${API_BASE}${path}`, { headers: { Accept: "application/json" } });

export interface ApiErrorMessage {
  title: string;
  desc: string;
}

const RATE_LIMITED: ApiErrorMessage = { title: "Too many requests", desc: "Too many requests, try again shortly" };
const PAUSED: ApiErrorMessage = {
  title: "Service unavailable",
  desc: "The service is paused or unavailable, try again later",
};

export const describeApiError = (
  status: number | undefined,
  fallback: string,
  retryAfter?: string
): ApiErrorMessage => {
  if (status === 429) return retryAfter ? RATE_LIMITED : PAUSED;
  if (status === undefined || status === 503) return PAUSED;
  return { title: "Something went wrong", desc: fallback };
};
