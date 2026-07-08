import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("garageNetDesktop", {
  copyText: (text: string) => ipcRenderer.invoke("clipboard:write-text", text),
  getAppInfo: () => ipcRenderer.invoke("app:info"),
  getDesktopSources: () => ipcRenderer.invoke("desktop:get-sources"),
  getMediaPermissionStatuses: () => ipcRenderer.invoke("media:statuses"),
  getScreenPermissionStatus: () => ipcRenderer.invoke("screen:permission-status"),
  logMedia: (message: string, details?: unknown) => ipcRenderer.invoke("media:log", message, details),
  openMediaPermissionSettings: (mediaType: "camera" | "microphone" | "screen") => ipcRenderer.invoke("media:open-permission-settings", mediaType),
  openScreenPermissionSettings: () => ipcRenderer.invoke("screen:open-permission-settings"),
  requestMediaAccess: (mediaType: "camera" | "microphone") => ipcRenderer.invoke("media:request-access", mediaType),
  selectDesktopSource: (sourceId: string) => ipcRenderer.invoke("desktop:select-source", sourceId)
});
