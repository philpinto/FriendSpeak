const { execFileSync } = require("node:child_process");
const { existsSync, readdirSync } = require("node:fs");
const { join } = require("node:path");

const permissionDescriptions = {
  NSCameraUsageDescription: "Camp needs camera access for video chat.",
  NSMicrophoneUsageDescription: "Camp needs microphone access for voice chat.",
  NSAudioCaptureUsageDescription: "Camp needs audio capture permission for voice chat.",
  NSScreenCaptureUsageDescription: "Camp needs screen recording permission to share your display or an app window."
};

function setPlistValue(plistPath, key, value) {
  try {
    execFileSync("/usr/libexec/PlistBuddy", ["-c", `Set :${key} ${value}`, plistPath], { stdio: "ignore" });
  } catch {
    execFileSync("/usr/libexec/PlistBuddy", ["-c", `Add :${key} string ${value}`, plistPath], { stdio: "ignore" });
  }
}

function patchPlist(plistPath) {
  if (!existsSync(plistPath)) return;

  for (const [key, value] of Object.entries(permissionDescriptions)) {
    setPlistValue(plistPath, key, value);
  }
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = join(context.appOutDir, appName);
  patchPlist(join(appPath, "Contents", "Info.plist"));

  const frameworksPath = join(appPath, "Contents", "Frameworks");
  if (!existsSync(frameworksPath)) return;

  for (const entry of readdirSync(frameworksPath)) {
    if (entry.endsWith(".app")) {
      patchPlist(join(frameworksPath, entry, "Contents", "Info.plist"));
    }
  }
};
