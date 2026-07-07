import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("garageNetDesktop", {
  getDesktopSources: () => ipcRenderer.invoke("desktop:get-sources"),
  getScreenPermissionStatus: () => ipcRenderer.invoke("screen:permission-status"),
  openScreenPermissionSettings: () => ipcRenderer.invoke("screen:open-permission-settings"),
  selectDesktopSource: (sourceId: string) => ipcRenderer.invoke("desktop:select-source", sourceId)
});
