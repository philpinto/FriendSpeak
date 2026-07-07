/// <reference types="vite/client" />

interface DesktopSourcePreview {
  id: string;
  name: string;
  thumbnail: string;
}

interface Window {
  garageNetDesktop?: {
    getDesktopSources: () => Promise<DesktopSourcePreview[]>;
  };
}
