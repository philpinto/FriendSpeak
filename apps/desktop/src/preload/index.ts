import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("garageNetDesktop", {
  getDesktopSources: () => ipcRenderer.invoke("desktop:get-sources"),
  selectDesktopSource: (sourceId: string) => ipcRenderer.invoke("desktop:select-source", sourceId)
});
