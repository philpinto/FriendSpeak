/// <reference types="vite/client" />

interface DesktopSourcePreview {
  id: string;
  name: string;
  type: "display" | "window";
  thumbnail: string;
}

type ScreenPermissionStatus = "not-determined" | "granted" | "denied" | "restricted" | "unknown";

interface Window {
  garageNetDesktop?: {
    getDesktopSources: () => Promise<DesktopSourcePreview[]>;
    getScreenPermissionStatus: () => Promise<ScreenPermissionStatus>;
    openScreenPermissionSettings: () => Promise<{ ok: boolean }>;
    selectDesktopSource: (sourceId: string) => Promise<{ ok: boolean }>;
  };
}
