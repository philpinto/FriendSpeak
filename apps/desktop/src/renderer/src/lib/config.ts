function uniqueUrls(urls: Array<string | undefined>) {
  return Array.from(new Set(urls.filter((url): url is string => Boolean(url))));
}

const publicApiUrl = import.meta.env.VITE_PUBLIC_API_URL ?? import.meta.env.VITE_API_URL ?? "http://localhost:4000";
const publicWsUrl = import.meta.env.VITE_PUBLIC_WS_URL ?? import.meta.env.VITE_WS_URL ?? "ws://localhost:4000";
const publicLiveKitUrl = import.meta.env.VITE_PUBLIC_LIVEKIT_URL ?? import.meta.env.VITE_LIVEKIT_URL;

const lanApiUrl = import.meta.env.VITE_LAN_API_URL ?? import.meta.env.VITE_API_FALLBACK_URL;
const lanWsUrl = import.meta.env.VITE_LAN_WS_URL ?? import.meta.env.VITE_WS_FALLBACK_URL;
const lanLiveKitUrl = import.meta.env.VITE_LAN_LIVEKIT_URL ?? import.meta.env.VITE_LIVEKIT_FALLBACK_URL;

export const API_URLS = uniqueUrls([publicApiUrl, lanApiUrl]);
export const WS_URLS = uniqueUrls([publicWsUrl, lanWsUrl]);
export const LIVEKIT_URLS = uniqueUrls([publicLiveKitUrl, lanLiveKitUrl]);

export const API_URL = API_URLS[0] ?? "http://localhost:4000";
export const WS_URL = WS_URLS[0] ?? "ws://localhost:4000";

let activeEndpointIndex = 0;

export function getActiveEndpointIndex() {
  return activeEndpointIndex;
}

export function getActiveEndpointLabel() {
  return activeEndpointIndex === 0 ? "public" : "lan-fallback";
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
