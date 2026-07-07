/// <reference types="vite/client" />

interface DesktopSourcePreview {
  id: string;
  name: string;
  type: "display" | "window";
  thumbnail: string;
}

interface Window {
  garageNetDesktop?: {
    getDesktopSources: () => Promise<DesktopSourcePreview[]>;
    selectDesktopSource: (sourceId: string) => Promise<{ ok: boolean }>;
  };
}
