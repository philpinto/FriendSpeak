/// <reference types="vite/client" />

interface DesktopSourcePreview {
  id: string;
  name: string;
  type: "display" | "window";
  thumbnail: string;
}

type ScreenPermissionStatus = "not-determined" | "granted" | "denied" | "restricted" | "unknown";

interface MediaPermissionStatuses {
  camera: ScreenPermissionStatus;
  microphone: ScreenPermissionStatus;
  screen: ScreenPermissionStatus;
}

interface CampAppInfo {
  version: string;
  platform: string;
  arch: string;
  packaged: boolean;
}

interface Window {
  garageNetDesktop?: {
    copyText: (text: string) => Promise<{ ok: boolean }>;
    getAppInfo: () => Promise<CampAppInfo>;
    getDesktopSources: () => Promise<DesktopSourcePreview[]>;
    getMediaPermissionStatuses: () => Promise<MediaPermissionStatuses>;
    getScreenPermissionStatus: () => Promise<ScreenPermissionStatus>;
    logMedia: (message: string, details?: unknown) => Promise<{ ok: boolean }>;
    openMediaPermissionSettings: (mediaType: "camera" | "microphone" | "screen") => Promise<{ ok: boolean }>;
    openScreenPermissionSettings: () => Promise<{ ok: boolean }>;
    requestMediaAccess: (mediaType: "camera" | "microphone") => Promise<{ granted: boolean; statuses: MediaPermissionStatuses }>;
    selectDesktopSource: (sourceId: string) => Promise<{ ok: boolean }>;
  };
}
