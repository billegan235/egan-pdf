import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Walk a macOS .app bundle without following symlinks and collect HFS+ entries.
 */
export function collectBundleEntries(srcRoot, destRoot) {
  const dirs = [destRoot];
  const files = [];
  const links = [];

  const walk = (srcDir, hfsDir) => {
    const entries = fs
      .readdirSync(srcDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const src = path.join(srcDir, entry.name);
      const hfs = `${hfsDir}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        links.push({ hfs, target: fs.readlinkSync(src) });
      } else if (entry.isDirectory()) {
        dirs.push(hfs);
        walk(src, hfs);
      } else if (entry.isFile()) {
        const mode = fs.statSync(src).mode;
        files.push({ src, hfs, exec: (mode & 0o111) !== 0 });
      }
    }
  };

  walk(srcRoot, destRoot);
  return { dirs, files, links };
}

/**
 * Format latest-mac.yml matching electron-updater and macSelfUpdater expectations.
 */
export function buildLatestMacYml({ version, zipInfo, dmgInfo, releaseDate }) {
  return [
    `version: ${version}`,
    "files:",
    `  - url: ${zipInfo.url}`,
    `    sha512: ${zipInfo.sha512}`,
    `    size: ${zipInfo.size}`,
    `  - url: ${dmgInfo.url}`,
    `    sha512: ${dmgInfo.sha512}`,
    `    size: ${dmgInfo.size}`,
    `path: ${zipInfo.url}`,
    `sha512: ${zipInfo.sha512}`,
    `releaseDate: '${releaseDate}'`,
    "",
  ].join("\n");
}

function fileHashInfo(filePath, urlName) {
  const buf = fs.readFileSync(filePath);
  return {
    url: urlName,
    sha512: crypto.createHash("sha512").update(buf).digest("base64"),
    size: buf.length,
  };
}

function clearMountedFinderInfo(mountedAppPath) {
  const py = [
    "import os, sys",
    "app_root = sys.argv[1]",
    "zeros = b'\\x00' * 32",
    "cleared = 0",
    "for dirpath, dirnames, filenames in os.walk(app_root, followlinks=False):",
    "    dirnames[:] = [d for d in dirnames if not os.path.islink(os.path.join(dirpath, d))]",
    "    for p in [dirpath] + [os.path.join(dirpath, f) for f in filenames]:",
    "        if os.path.islink(p):",
    "            continue",
    "        os.setxattr(p, 'osx.com.apple.FinderInfo', zeros)",
    "        val = os.getxattr(p, 'osx.com.apple.FinderInfo')",
    "        assert val == zeros, f'FinderInfo not cleared on {p}: {val!r}'",
    "        assert 'osx.com.apple.FinderInfo' not in os.listxattr(p), f'FinderInfo still listed on {p}'",
    "        cleared += 1",
    "print(f'[package-mac-linux] Zeroed osx.com.apple.FinderInfo on {cleared} entries.')",
  ].join("\n");
  execFileSync("sudo", ["python3", "-c", py, mountedAppPath], { stdio: "inherit" });
}

function populateViaKernelMount(rawHfs, appBundlePath, appBundleName) {
  const mntDir = "/mnt/dmg";
  execFileSync("sudo", ["mkdir", "-p", mntDir], { stdio: "inherit" });
  const mountRes = spawnSync("sudo", ["mount", "-t", "hfsplus", "-o", "loop", rawHfs, mntDir], {
    stdio: "pipe",
  });
  if (mountRes.status !== 0) {
    return false;
  }
  let ok = false;
  try {
    execFileSync("sudo", ["cp", "-a", appBundlePath, `${mntDir}/`], { stdio: "inherit" });
    execFileSync("sudo", ["ln", "-s", "/Applications", `${mntDir}/Applications`], {
      stdio: "inherit",
    });
    clearMountedFinderInfo(`${mntDir}/${appBundleName}`);
    execFileSync("sync", [], { stdio: "inherit" });
    ok = true;
  } catch (err) {
    console.warn(
      `[package-mac-linux] Kernel hfsplus populate/FinderInfo strip failed; will fall back to userspace hfsplus: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    execFileSync("sudo", ["umount", mntDir], { stdio: "inherit" });
  }
  if (!ok) {
    return false;
  }
  console.log(`[package-mac-linux] Populated ${appBundleName} via kernel hfsplus mount.`);
  return true;
}

function populateViaUserspaceHfsplus(rawHfs, appBundlePath, appBundleName) {
  const { dirs, files, links } = collectBundleEntries(appBundlePath, `/${appBundleName}`);
  for (const dir of dirs) {
    execFileSync("hfsplus", [rawHfs, "mkdir", dir], { stdio: "pipe" });
  }
  for (const file of files) {
    execFileSync("hfsplus", [rawHfs, "add", file.src, file.hfs], { stdio: "pipe" });
    if (file.exec) {
      execFileSync("hfsplus", [rawHfs, "chmod", "0755", file.hfs], { stdio: "pipe" });
    }
  }
  for (const link of links) {
    execFileSync("hfsplus", [rawHfs, "symlink", link.hfs, link.target], { stdio: "pipe" });
  }
  execFileSync("hfsplus", [rawHfs, "symlink", "/Applications", "/Applications"], { stdio: "pipe" });
  console.log(
    `[package-mac-linux] Populated via userspace hfsplus: ${dirs.length} dirs, ${files.length} files, ${links.length + 1} symlinks.`
  );
  execFileSync("hfsplus", [rawHfs, "ls", "/"], { stdio: "inherit" });
}

function main() {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
  };
  const appName = getArg("--app-name");
  const slug = getArg("--slug");
  if (!appName || !slug) {
    console.error("Usage: node scripts/package-mac-linux.mjs --app-name \"App Name\" --slug App-Slug");
    process.exit(1);
  }

  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const version = pkg.version;
  const appBundleName = `${appName}.app`;
  const appBundlePath = path.resolve("release/mac-arm64", appBundleName);
  const zipName = `${slug}-${version}-arm64-mac.zip`;
  const dmgName = `${slug}-${version}-arm64.dmg`;
  const zipPath = path.resolve("release", zipName);
  const dmgPath = path.resolve("release", dmgName);
  const rawHfs = "/tmp/raw.hfs";

  execFileSync("zip", ["-ry", zipPath, appBundleName], {
    cwd: path.resolve("release/mac-arm64"),
    stdio: "inherit",
  });

  const duOut = execFileSync("du", ["-sm", appBundlePath], { encoding: "utf8" });
  const appMb = Number.parseInt(duOut.trim().split(/\s+/)[0], 10);
  const imgMb = Math.max(appMb + 120, Math.ceil(appMb * 1.35));

  fs.rmSync(rawHfs, { force: true });
  execFileSync("dd", ["if=/dev/zero", `of=${rawHfs}`, "bs=1M", `count=${imgMb}`, "status=none"], {
    stdio: "inherit",
  });
  execFileSync("mkfs.hfsplus", ["-v", appName, rawHfs], { stdio: "inherit" });

  if (!populateViaKernelMount(rawHfs, appBundlePath, appBundleName)) {
    console.log("[package-mac-linux] Kernel hfsplus mount unavailable; falling back to userspace hfsplus.");
    execFileSync("mkfs.hfsplus", ["-v", appName, rawHfs], { stdio: "inherit" });
    populateViaUserspaceHfsplus(rawHfs, appBundlePath, appBundleName);
  }

  execFileSync("dmg", ["build", rawHfs, dmgPath], { stdio: "inherit" });
  fs.rmSync(rawHfs, { force: true });

  const yml = buildLatestMacYml({
    version,
    zipInfo: fileHashInfo(zipPath, zipName),
    dmgInfo: fileHashInfo(dmgPath, dmgName),
    releaseDate: new Date().toISOString(),
  });
  fs.writeFileSync(path.resolve("release/latest-mac.yml"), yml, "utf8");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
