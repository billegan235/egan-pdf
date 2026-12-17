import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLatestMacYml, collectBundleEntries } from "../scripts/package-mac-linux.mjs";

describe("package-mac-linux", () => {
  it.skipIf(process.platform === "win32")(
    "collects directories, executable flags, and symlinks without following symlinks",
    () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mac-linux-pkg-"));
    try {
      const appDir = path.join(tmp, "Egan PDF.app");
      fs.mkdirSync(path.join(appDir, "Contents/MacOS"), { recursive: true });
      fs.mkdirSync(path.join(appDir, "Contents/Frameworks/F.framework/Versions/A/Resources"), {
        recursive: true,
      });
      const binPath = path.join(appDir, "Contents/MacOS/Egan PDF");
      fs.writeFileSync(binPath, "#!/bin/sh\n");
      fs.chmodSync(binPath, 0o755);
      const plistPath = path.join(appDir, "Contents/Info.plist");
      fs.writeFileSync(plistPath, "<plist/>");
      fs.chmodSync(plistPath, 0o644);
      fs.symlinkSync(
        "A",
        path.join(appDir, "Contents/Frameworks/F.framework/Versions/Current")
      );
      fs.symlinkSync(
        "Versions/Current/Resources",
        path.join(appDir, "Contents/Frameworks/F.framework/Resources")
      );

      const { dirs, files, links } = collectBundleEntries(appDir, "/Egan PDF.app");
      expect(dirs).toContain("/Egan PDF.app");
      expect(dirs).toContain("/Egan PDF.app/Contents/MacOS");
      expect(dirs).not.toContain("/Egan PDF.app/Contents/Frameworks/F.framework/Resources");
      expect(files.find((f) => f.hfs === "/Egan PDF.app/Contents/MacOS/Egan PDF")?.exec).toBe(true);
      expect(files.find((f) => f.hfs === "/Egan PDF.app/Contents/Info.plist")?.exec).toBe(false);
      expect(links).toEqual(
        expect.arrayContaining([
          {
            hfs: "/Egan PDF.app/Contents/Frameworks/F.framework/Versions/Current",
            target: "A",
          },
          {
            hfs: "/Egan PDF.app/Contents/Frameworks/F.framework/Resources",
            target: "Versions/Current/Resources",
          },
        ])
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("formats latest-mac.yml with zip primary path and dmg secondary asset", () => {
    const yml = buildLatestMacYml({
      version: "1.1.16",
      zipInfo: { url: "Egan-PDF-1.1.16-arm64-mac.zip", sha512: "abc==", size: 100 },
      dmgInfo: { url: "Egan-PDF-1.1.16-arm64.dmg", sha512: "def==", size: 200 },
      releaseDate: "2026-12-17T00:00:00.000Z",
    });
    expect(yml).toContain("version: 1.1.16");
    expect(yml).toContain("path: Egan-PDF-1.1.16-arm64-mac.zip");
    expect(yml).toContain("url: Egan-PDF-1.1.16-arm64.dmg");
    expect(yml).toContain("releaseDate: '2026-12-17T00:00:00.000Z'");
  });
});
