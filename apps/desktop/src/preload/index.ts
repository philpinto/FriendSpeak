import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("garageNetDesktop", {
  getDesktopSources: () => ipcRenderer.invoke("desktop:get-sources")
});
