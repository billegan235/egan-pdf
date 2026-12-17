import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSha512FromMacManifest, resolveAppBundlePath } from "./updaterLogic";

export interface StagedMacUpdate {
  version: string;
  stagingDir: string;
  stagedAppPath: string;
  targetAppPath: string;
}

/** Checks whether the running macOS bundle is outside DMGs and writable on disk. */
export function canSelfUpdateMacApp(execPath: string): {
  eligible: boolean;
  appBundlePath: string | null;
} {
  if (process.platform !== "darwin") {
    return { eligible: false, appBundlePath: null };
  }
  const appBundlePath = resolveAppBundlePath(execPath);
  if (!appBundlePath) {
    return { eligible: false, appBundlePath: null };
  }
  try {
    fs.accessSync(path.dirname(appBundlePath), fs.constants.W_OK);
    fs.accessSync(appBundlePath, fs.constants.W_OK);
    return { eligible: true, appBundlePath };
  } catch {
    return { eligible: false, appBundlePath: null };
  }
}

function execFileAsync(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, _stdout, stderr) => {
      if (err) {
        reject(new Error(stderr?.trim() || err.message));
        return;
      }
      resolve();
    });
  });
}

function quoteShellSingle(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function extractZipFileName(zipUrl: string): string | undefined {
  try {
    const parsed = new URL(zipUrl);
    const base = path.basename(parsed.pathname);
    return base || undefined;
  } catch {
    return undefined;
  }
}

/** Downloads, SHA-512 verifies, and stages the extracted macOS `.app` bundle. */
export async function downloadAndStageMacUpdate(opts: {
  zipUrl: string;
  manifestUrl?: string;
  expectedBundleId: string;
  productName: string;
  version: string;
  onProgress?: (percent: number) => void;
}): Promise<StagedMacUpdate> {
  const { eligible, appBundlePath } = canSelfUpdateMacApp(process.execPath);
  if (!eligible || !appBundlePath) {
    throw new Error("macOS bundle is not in a writable Applications folder.");
  }

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-mac-update-"));
  const zipPath = path.join(stagingDir, "update.zip");
  const extractDir = path.join(stagingDir, "extracted");

  try {
    const res = await fetch(opts.zipUrl, {
      redirect: "follow",
      headers: { "User-Agent": "EganPDF-Updater" },
    });
    if (!res.ok || !res.body) {
      throw new Error(`Failed to download macOS update (${res.status}).`);
    }

    const totalBytes = Number(res.headers.get("content-length") || "0");
    const hash = crypto.createHash("sha512");
    const writeStream = fs.createWriteStream(zipPath);
    const reader = res.body.getReader();

    let downloaded = 0;
    let lastReported = -1;

    await new Promise<void>((resolve, reject) => {
      writeStream.on("error", reject);
      writeStream.on("finish", resolve);

      (async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;
            hash.update(value);
            downloaded += value.byteLength;
            if (!writeStream.write(value)) {
              await new Promise<void>((drainResolve) => writeStream.once("drain", drainResolve));
            }
            if (opts.onProgress && totalBytes > 0) {
              const pct = Math.min(90, Math.round((downloaded / totalBytes) * 90));
              if (pct !== lastReported) {
                lastReported = pct;
                opts.onProgress(pct);
              }
            }
          }
          writeStream.end();
        } catch (streamErr) {
          writeStream.destroy();
          reject(streamErr);
        }
      })().catch(reject);
    });

    const actualSha512 = hash.digest("base64");

    if (opts.manifestUrl) {
      const ymlRes = await fetch(opts.manifestUrl, {
        redirect: "follow",
        headers: { "User-Agent": "EganPDF-Updater" },
      });
      if (ymlRes.ok) {
        const ymlText = await ymlRes.text();
        const expectedSha = parseSha512FromMacManifest(ymlText, extractZipFileName(opts.zipUrl));
        if (expectedSha && expectedSha !== actualSha512) {
          throw new Error("SHA-512 checksum mismatch for macOS update.");
        }
      }
    }

    fs.mkdirSync(extractDir, { recursive: true });
    await execFileAsync("/usr/bin/ditto", ["-xk", zipPath, extractDir]);
    opts.onProgress?.(95);

    const expectedAppName = `${opts.productName}.app`;
    let stagedAppPath = path.join(extractDir, expectedAppName);
    if (!fs.existsSync(stagedAppPath)) {
      const foundApp = fs
        .readdirSync(extractDir)
        .find((entry) => entry.toLowerCase().endsWith(".app"));
      if (!foundApp) {
        throw new Error("Downloaded macOS archive did not contain an application bundle.");
      }
      stagedAppPath = path.join(extractDir, foundApp);
    }

    const plistPath = path.join(stagedAppPath, "Contents", "Info.plist");
    if (!fs.existsSync(plistPath)) {
      throw new Error("Extracted macOS application is missing Contents/Info.plist.");
    }
    const plistText = fs.readFileSync(plistPath, "utf8");
    if (!plistText.includes(opts.expectedBundleId)) {
      throw new Error("Extracted macOS application bundle ID did not match.");
    }

    opts.onProgress?.(100);
    return {
      version: opts.version,
      stagingDir,
      stagedAppPath,
      targetAppPath: appBundlePath,
    };
  } catch (err) {
    try {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

/** Spawns a detached shell helper to swap the updated bundle cleanly after exit. */
export function applyStagedMacUpdate(
  staged: StagedMacUpdate,
  opts: { relaunch: boolean; pid: number }
): void {
  const scriptPath = path.join(os.tmpdir(), `pdf-apply-update-${Date.now()}.sh`);
  const script = [
    "#!/bin/sh",
    "set -eu",
    `PID=${quoteShellSingle(String(opts.pid))}`,
    `TARGET=${quoteShellSingle(staged.targetAppPath)}`,
    `STAGED=${quoteShellSingle(staged.stagedAppPath)}`,
    `STAGING_DIR=${quoteShellSingle(staged.stagingDir)}`,
    'BACKUP="${TARGET}.prev-update"',
    `RELAUNCH=${quoteShellSingle(opts.relaunch ? "1" : "0")}`,
    "i=0",
    'while kill -0 "$PID" 2>/dev/null && [ "$i" -lt 60 ]; do',
    "  sleep 0.25",
    "  i=$((i + 1))",
    "done",
    'rm -rf "$BACKUP"',
    'mv "$TARGET" "$BACKUP"',
    'if /usr/bin/ditto "$STAGED" "$TARGET"; then',
    '  rm -rf "$BACKUP" "$STAGING_DIR"',
    '  /usr/bin/xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true',
    '  if [ "$RELAUNCH" = "1" ]; then',
    '    /usr/bin/open -n "$TARGET"',
    "  fi",
    "else",
    '  rm -rf "$TARGET"',
    '  mv "$BACKUP" "$TARGET"',
    '  rm -rf "$STAGING_DIR"',
    "  exit 1",
    "fi",
    'rm -f "$0"',
    "",
  ].join("\n");

  fs.writeFileSync(scriptPath, script, { mode: 0o700 });
  const child = spawn("/bin/sh", [scriptPath], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}
