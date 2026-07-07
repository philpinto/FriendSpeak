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

interface Window {
  garageNetDesktop?: {
    getDesktopSources: () => Promise<DesktopSourcePreview[]>;
    getMediaPermissionStatuses: () => Promise<MediaPermissionStatuses>;
    getScreenPermissionStatus: () => Promise<ScreenPermissionStatus>;
    logMedia: (message: string, details?: unknown) => Promise<{ ok: boolean }>;
    openScreenPermissionSettings: () => Promise<{ ok: boolean }>;
    selectDesktopSource: (sourceId: string) => Promise<{ ok: boolean }>;
  };
}
