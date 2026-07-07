function uniqueUrls(urls: Array<string | undefined>) {
  return Array.from(new Set(urls.filter((url): url is string => Boolean(url))));
}

export const API_URLS = uniqueUrls([import.meta.env.VITE_API_URL ?? "http://localhost:4000", import.meta.env.VITE_API_FALLBACK_URL]);
export const WS_URLS = uniqueUrls([import.meta.env.VITE_WS_URL ?? "ws://localhost:4000", import.meta.env.VITE_WS_FALLBACK_URL]);
export const LIVEKIT_URLS = uniqueUrls([import.meta.env.VITE_LIVEKIT_URL, import.meta.env.VITE_LIVEKIT_FALLBACK_URL]);

export const API_URL = API_URLS[0] ?? "http://localhost:4000";
export const WS_URL = WS_URLS[0] ?? "ws://localhost:4000";

let activeEndpointIndex = 0;

export function getActiveEndpointIndex() {
  return activeEndpointIndex;
}

export function setActiveEndpointIndex(index: number) {
  activeEndpointIndex = index;
}

export function orderedEndpointIndexes() {
  const endpointCount = Math.max(API_URLS.length, WS_URLS.length, LIVEKIT_URLS.length);
  return Array.from(new Set([activeEndpointIndex, ...Array.from({ length: endpointCount }, (_, index) => index)]));
}

export function getActiveLiveKitUrl(serverUrl: string) {
  return LIVEKIT_URLS[activeEndpointIndex] ?? serverUrl;
}
