import { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, session, shell, systemPreferences } from "electron";
import { join } from "node:path";

app.setName("Camp");
app.commandLine.appendSwitch(
  "enable-features",
  "MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride,PulseaudioLoopbackForScreenShare"
);

const isDev = !app.isPackaged;
let selectedDesktopSourceId: string | null = null;

function mediaLog(message: string, details?: unknown) {
  const suffix = details === undefined ? "" : ` ${JSON.stringify(details)}`;
  console.log(`[camp:media] ${message}${suffix}`);
}

function mediaStatuses() {
  if (process.platform !== "darwin") {
    return {
      camera: "granted",
      microphone: "granted",
      screen: "granted"
    };
  }

  return {
    camera: systemPreferences.getMediaAccessStatus("camera"),
    microphone: systemPreferences.getMediaAccessStatus("microphone"),
    screen: systemPreferences.getMediaAccessStatus("screen")
  };
}

function mediaPermissionSettingsUrl(mediaType: "camera" | "microphone" | "screen") {
  if (mediaType === "camera") return "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera";
  if (mediaType === "microphone") return "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone";
  return "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 820,
    minWidth: 1200,
    minHeight: 680,
    backgroundColor: "#0b1117",
    title: "Camp",
    webPreferences: {
      preload: join(__dirname, "../preload/index.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  win.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    if (message.includes("[camp:media]")) {
      console.log(`[camp:renderer:${level}] ${message} (${sourceId}:${line})`);
    }
  });

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    mediaLog("permission request", { permission, statuses: mediaStatuses() });
    callback(["media", "display-capture"].includes(permission));
  });

  ipcMain.handle("desktop:get-sources", async () => {
    mediaLog("desktop source request started", { statuses: mediaStatuses() });
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 640, height: 360 }
    });
    mediaLog("desktop source request finished", {
      displays: sources.filter((source) => source.id.startsWith("screen:")).length,
      windows: sources.filter((source) => !source.id.startsWith("screen:")).length,
      statuses: mediaStatuses()
    });

    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      type: source.id.startsWith("screen:") ? "display" : "window",
      thumbnail: source.thumbnail.toDataURL()
    }));
  });

  ipcMain.handle("app:info", () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged
  }));

  ipcMain.handle("clipboard:write-text", (_event, text: string) => {
    clipboard.writeText(text);
    return { ok: true };
  });

  ipcMain.handle("media:statuses", () => mediaStatuses());

  ipcMain.handle("media:request-access", async (_event, mediaType: "camera" | "microphone") => {
    if (process.platform !== "darwin") {
      return { granted: true, statuses: mediaStatuses() };
    }

    const before = mediaStatuses();
    const granted = await systemPreferences.askForMediaAccess(mediaType);
    const after = mediaStatuses();
    mediaLog("native media access requested", { mediaType, granted, before, after });
    return { granted, statuses: after };
  });

  ipcMain.handle("media:log", (_event, message: string, details?: unknown) => {
    mediaLog(message, details);
    return { ok: true };
  });

  ipcMain.handle("media:open-permission-settings", async (_event, mediaType: "camera" | "microphone" | "screen") => {
    if (process.platform === "darwin") {
      await shell.openExternal(mediaPermissionSettingsUrl(mediaType));
    }

    return { ok: true };
  });

  ipcMain.handle("screen:permission-status", () => {
    const status = mediaStatuses().screen;
    mediaLog("screen permission status", { status });
    return status;
  });

  ipcMain.handle("screen:open-permission-settings", async () => {
    if (process.platform === "darwin") {
      await shell.openExternal(mediaPermissionSettingsUrl("screen"));
    }

    return { ok: true };
  });

  ipcMain.handle("desktop:select-source", async (_event, sourceId: string) => {
    selectedDesktopSourceId = sourceId;
    mediaLog("desktop source selected", { sourceId });
    return { ok: true };
  });

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    mediaLog("display media request", { selectedDesktopSourceId, statuses: mediaStatuses() });
    if (!selectedDesktopSourceId) {
      mediaLog("display media request rejected because no source was selected");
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
      mediaLog("display media request rejected because selected source disappeared");
      callback({});
      return;
    }

    mediaLog("display media request approved", { sourceId: selected.id, sourceName: selected.name });
    callback({ video: selected, audio: "loopback" });
  }, { useSystemPicker: false });

  mediaLog("app ready", {
    appPath: app.getAppPath(),
    userData: app.getPath("userData"),
    packaged: app.isPackaged,
    statuses: mediaStatuses()
  });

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
