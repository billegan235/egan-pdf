import { app, BrowserWindow, shell } from "electron";
import { autoUpdater } from "electron-updater";
import type { UpdateStatus } from "./types";
import { checkGithubLatestRelease } from "./updaterLogic";

const GITHUB_OWNER = "billegan235";
const GITHUB_REPO = "egan-pdf";
const RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

let getWindowsFn: () => BrowserWindow[] = () => BrowserWindow.getAllWindows();
let initialized = false;
let manualCheckInProgress = false;

let currentStatus: UpdateStatus = {
  state: "idle",
  currentVersion: app.getVersion(),
};

function setStatus(next: UpdateStatus): void {
  currentStatus = next;
  for (const win of getWindowsFn()) {
    if (win && !win.isDestroyed()) {
      win.webContents.send("updater:status", currentStatus);
    }
  }
}

export function getUpdateStatus(): UpdateStatus {
  return currentStatus;
}

export function openReleasesPage(): void {
  const target = currentStatus.downloadUrl || RELEASES_URL;
  if (/^https:\/\//i.test(target)) {
    void shell.openExternal(target);
  }
}

export async function checkForUpdates(manual = false): Promise<UpdateStatus> {
  const currentVersion = app.getVersion();
  if (!app.isPackaged) {
    if (manual) {
      setStatus({
        state: "up-to-date",
        currentVersion,
        message: "Auto-updates activate in packaged builds.",
      });
    } else {
      setStatus({ state: "idle", currentVersion });
    }
    return currentStatus;
  }

  manualCheckInProgress = manual;
  setStatus({
    state: "checking",
    currentVersion,
    message: "Checking for updates…",
  });

  // On unsigned macOS builds, Squirrel.Mac rejects updates without an Apple Developer signature.
  // Check GitHub Releases directly so Mac users still get a clean in-app update banner + 1-click DMG download.
  if (process.platform === "darwin") {
    try {
      const res = await checkGithubLatestRelease(
        GITHUB_OWNER,
        GITHUB_REPO,
        currentVersion,
        "darwin"
      );
      if (res.updateAvailable) {
        setStatus({
          state: "available",
          currentVersion,
          version: res.latestVersion,
          manualOnly: true,
          downloadUrl: res.downloadUrl,
          message: `Egan PDF v${res.latestVersion} is available.`,
        });
      } else {
        setStatus({
          state: manual ? "up-to-date" : "idle",
          currentVersion,
          message: manual ? `Egan PDF v${currentVersion} is up to date.` : undefined,
        });
      }
    } catch (err) {
      setStatus({
        state: manual ? "error" : "idle",
        currentVersion,
        message: manual
          ? `Could not check for updates: ${err instanceof Error ? err.message : String(err)}`
          : undefined,
      });
    }
    return currentStatus;
  }

  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    setStatus({
      state: manual ? "error" : "idle",
      currentVersion,
      message: manual
        ? `Update check failed: ${err instanceof Error ? err.message : String(err)}`
        : undefined,
    });
  }

  return currentStatus;
}

export async function downloadUpdate(): Promise<void> {
  if (currentStatus.manualOnly && currentStatus.downloadUrl) {
    if (/^https:\/\//i.test(currentStatus.downloadUrl)) {
      await shell.openExternal(currentStatus.downloadUrl);
    }
    return;
  }
  if (!app.isPackaged) return;
  try {
    setStatus({
      state: "downloading",
      currentVersion: app.getVersion(),
      version: currentStatus.version,
      percent: 0,
      message: `Downloading Egan PDF v${currentStatus.version ?? ""}…`,
    });
    await autoUpdater.downloadUpdate();
  } catch (err) {
    setStatus({
      state: "error",
      currentVersion: app.getVersion(),
      message: `Download failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

export function installUpdate(): void {
  if (app.isPackaged && currentStatus.state === "downloaded") {
    autoUpdater.quitAndInstall(false, true);
  }
}

export function initAutoUpdater(
  getWindow?: () => BrowserWindow | BrowserWindow[] | null
): void {
  getWindowsFn = () => {
    const res = getWindow ? getWindow() : BrowserWindow.getAllWindows();
    if (!res) return BrowserWindow.getAllWindows();
    return Array.isArray(res) ? res : [res];
  };
  if (initialized) return;
  initialized = true;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    setStatus({
      state: "checking",
      currentVersion: app.getVersion(),
      message: "Checking for updates…",
    });
  });

  autoUpdater.on("update-available", (info) => {
    setStatus({
      state: "available",
      currentVersion: app.getVersion(),
      version: info.version,
      manualOnly: false,
      downloadUrl: RELEASES_URL,
      message: `Egan PDF v${info.version} is available.`,
    });
  });

  autoUpdater.on("update-not-available", () => {
    const ver = app.getVersion();
    setStatus({
      state: manualCheckInProgress ? "up-to-date" : "idle",
      currentVersion: ver,
      message: manualCheckInProgress ? `Egan PDF v${ver} is up to date.` : undefined,
    });
    manualCheckInProgress = false;
  });

  autoUpdater.on("download-progress", (prog) => {
    setStatus({
      state: "downloading",
      currentVersion: app.getVersion(),
      version: currentStatus.version,
      percent: Math.round(prog.percent ?? 0),
      message: `Downloading Egan PDF v${currentStatus.version ?? ""}…`,
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    setStatus({
      state: "downloaded",
      currentVersion: app.getVersion(),
      version: info.version,
      percent: 100,
      message: `Egan PDF v${info.version} is ready to install.`,
    });
  });

  autoUpdater.on("error", (err) => {
    const ver = app.getVersion();
    setStatus({
      state: manualCheckInProgress ? "error" : "idle",
      currentVersion: ver,
      message: manualCheckInProgress ? `Update error: ${err.message}` : undefined,
    });
    manualCheckInProgress = false;
  });

  if (app.isPackaged) {
    setTimeout(() => {
      checkForUpdates(false).catch(() => {});
    }, 5000);
    setInterval(() => {
      checkForUpdates(false).catch(() => {});
    }, FOUR_HOURS_MS);
  }
}
