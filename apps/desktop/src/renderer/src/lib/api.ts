import { API_URLS, orderedEndpointIndexes, setActiveEndpointIndex } from "./config";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export async function apiRequest<T>(path: string, options: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");

  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }

  let lastNetworkError: unknown;

  for (const endpointIndex of orderedEndpointIndexes()) {
    const apiUrl = API_URLS[endpointIndex];
    if (!apiUrl) continue;

    try {
      const response = await fetch(`${apiUrl}${path}`, {
        ...options,
        headers,
        credentials: "include"
      });

      setActiveEndpointIndex(endpointIndex);

      const text = await response.text();
      const data = text ? JSON.parse(text) : undefined;

      if (!response.ok) {
        throw new ApiError(data?.message ?? "Request failed", response.status);
      }

      return data as T;
    } catch (cause) {
      if (cause instanceof ApiError) {
        throw cause;
      }
      lastNetworkError = cause;
    }
  }

  throw lastNetworkError instanceof Error ? lastNetworkError : new Error("Unable to reach Camp server");
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value);
}
