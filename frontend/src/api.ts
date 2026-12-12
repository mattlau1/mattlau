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

export const describeApiError = (status: number | undefined, fallback: string): ApiErrorMessage => {
  if (status === 429) return { title: "Too many requests", desc: "Please wait a while and try again." };
  if (status === undefined || status === 503) {
    return { title: "Service temporarily unavailable", desc: "The link service is paused right now. Please try again later." };
  }
  return { title: "Something went wrong", desc: fallback };
};
