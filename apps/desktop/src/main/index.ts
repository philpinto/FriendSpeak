import { app, BrowserWindow, desktopCapturer, ipcMain, session, shell, systemPreferences } from "electron";
import { join } from "node:path";

app.setName("Camp");

const isDev = !app.isPackaged;
let selectedDesktopSourceId: string | null = null;

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: "#0b1117",
    title: "Camp",
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(["media", "display-capture"].includes(permission));
  });

  ipcMain.handle("desktop:get-sources", async () => {
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 640, height: 360 }
    });

    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      type: source.id.startsWith("screen:") ? "display" : "window",
      thumbnail: source.thumbnail.toDataURL()
    }));
  });

  ipcMain.handle("screen:permission-status", () => {
    if (process.platform !== "darwin") {
      return "granted";
    }

    return systemPreferences.getMediaAccessStatus("screen");
  });

  ipcMain.handle("screen:open-permission-settings", async () => {
    if (process.platform === "darwin") {
      await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
    }

    return { ok: true };
  });

  ipcMain.handle("desktop:select-source", async (_event, sourceId: string) => {
    selectedDesktopSourceId = sourceId;
    return { ok: true };
  });

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    if (!selectedDesktopSourceId) {
      callback({});
      return;
    }

    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 0, height: 0 }
    });
    const selected = sources.find((source) => source.id === selectedDesktopSourceId);
    selectedDesktopSourceId = null;

    if (!selected) {
      callback({});
      return;
    }

    callback({ video: selected });
  }, { useSystemPicker: false });

  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
