import { describe, expect, it, vi } from "vitest";
import {
  checkGithubLatestRelease,
  compareSemver,
  parseSha512FromMacManifest,
  pickMacManifestUrl,
  pickPlatformMacZipUrl,
  pickPlatformReleaseAssetUrl,
  pickReleaseDownloadUrl,
  resolveAppBundlePath,
  selectLatestReleaseForPlatform,
} from "../electron/updaterLogic";

describe("updaterLogic", () => {
  it("compares semver strings with optional v prefix", () => {
    expect(compareSemver("1.0.1", "1.0.0")).toBeGreaterThan(0);
    expect(compareSemver("v1.2.0", "1.1.9")).toBeGreaterThan(0);
    expect(compareSemver("v1.0.0", "1.0.0")).toBe(0);
    expect(compareSemver("1.0.0", "1.1.0")).toBeLessThan(0);
  });

  it("picks strictly the right platform installer asset or returns null when missing", () => {
    const assets = [
      { name: "Egan-PDF-Setup-1.1.0.exe.blockmap", browser_download_url: "https://ex/blockmap" },
      { name: "Egan-PDF-Setup-1.1.0.exe", browser_download_url: "https://ex/win.exe" },
      { name: "Egan-PDF-1.1.0-arm64.dmg", browser_download_url: "https://ex/mac.dmg" },
    ];
    expect(pickReleaseDownloadUrl(assets, "win32", "https://ex/rel")).toBe("https://ex/win.exe");
    expect(pickReleaseDownloadUrl(assets, "darwin", "https://ex/rel")).toBe("https://ex/mac.dmg");
    expect(pickReleaseDownloadUrl([], "darwin", "https://ex/rel")).toBe("https://ex/rel");
    expect(
      pickPlatformReleaseAssetUrl(
        [{ name: "Egan-PDF-Setup-1.1.12.exe", browser_download_url: "https://ex/win.exe" }],
        "darwin"
      )
    ).toBeNull();
    expect(
      pickPlatformReleaseAssetUrl(
        [{ name: "Egan-PDF-1.1.2-arm64.dmg", browser_download_url: "https://ex/mac.dmg" }],
        "win32"
      )
    ).toBeNull();
  });

  it("never advertises a Windows-only release to macOS and picks newest Mac DMG instead", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify([
          {
            tag_name: "v1.1.12",
            html_url: "https://github.com/billegan235/egan-pdf/releases/tag/v1.1.12",
            assets: [
              {
                name: "Egan-PDF-Setup-1.1.12.exe",
                browser_download_url:
                  "https://github.com/billegan235/egan-pdf/releases/download/v1.1.12/Egan-PDF-Setup-1.1.12.exe",
              },
            ],
          },
          {
            tag_name: "v1.1.2",
            html_url: "https://github.com/billegan235/egan-pdf/releases/tag/v1.1.2",
            assets: [
              {
                name: "Egan-PDF-1.1.2-arm64.dmg",
                browser_download_url:
                  "https://github.com/billegan235/egan-pdf/releases/download/v1.1.2/Egan-PDF-1.1.2-arm64.dmg",
              },
            ],
          },
        ]),
        { status: 200 }
      );
    });

    const macFrom111 = await checkGithubLatestRelease(
      "billegan235",
      "egan-pdf",
      "1.1.1",
      "darwin",
      mockFetch as unknown as typeof fetch
    );
    expect(macFrom111.updateAvailable).toBe(true);
    expect(macFrom111.latestVersion).toBe("1.1.2");
    expect(macFrom111.downloadUrl).toContain("Egan-PDF-1.1.2-arm64.dmg");
    expect(macFrom111.downloadUrl).not.toContain(".exe");

    const macFrom1112 = await checkGithubLatestRelease(
      "billegan235",
      "egan-pdf",
      "1.1.12",
      "darwin",
      mockFetch as unknown as typeof fetch
    );
    expect(macFrom1112.updateAvailable).toBe(false);

    const macFrom113 = await checkGithubLatestRelease(
      "billegan235",
      "egan-pdf",
      "1.1.3",
      "darwin",
      mockFetch as unknown as typeof fetch
    );
    expect(macFrom113.updateAvailable).toBe(false);
    expect(macFrom113.missingPlatformAsset).toBe(true);
    expect(macFrom113.latestRepoVersion).toBe("1.1.12");

    const winRes = await checkGithubLatestRelease(
      "billegan235",
      "egan-pdf",
      "1.1.10",
      "win32",
      mockFetch as unknown as typeof fetch
    );
    expect(winRes.updateAvailable).toBe(true);
    expect(winRes.latestVersion).toBe("1.1.12");
    expect(winRes.downloadUrl).toContain("Egan-PDF-Setup-1.1.12.exe");
  });

  it("ignores draft and prerelease entries", () => {
    const res = selectLatestReleaseForPlatform(
      [
        {
          tag_name: "v9.9.9",
          draft: true,
          assets: [{ name: "Egan-PDF-9.9.9-arm64.dmg", browser_download_url: "https://ex/draft.dmg" }],
        },
        {
          tag_name: "v1.1.13",
          assets: [{ name: "Egan-PDF-1.1.13-arm64.dmg", browser_download_url: "https://ex/1.1.13.dmg" }],
        },
      ],
      "1.1.12",
      "darwin",
      "https://github.com/billegan235/egan-pdf/releases"
    );
    expect(res.updateAvailable).toBe(true);
    expect(res.latestVersion).toBe("1.1.13");
    expect(res.downloadUrl).toBe("https://ex/1.1.13.dmg");
  });

  it("extracts macOS zip/manifest URLs, parses SHA-512, and validates writable bundle paths", () => {
    const assets = [
      { name: "Egan-PDF-1.1.15-arm64.dmg", browser_download_url: "https://ex/Egan-PDF-1.1.15-arm64.dmg" },
      { name: "Egan-PDF-1.1.15-arm64-mac.zip", browser_download_url: "https://ex/Egan-PDF-1.1.15-arm64-mac.zip" },
      { name: "latest-mac.yml", browser_download_url: "https://ex/latest-mac.yml" },
    ];
    expect(pickPlatformMacZipUrl(assets)).toBe("https://ex/Egan-PDF-1.1.15-arm64-mac.zip");
    expect(pickMacManifestUrl(assets)).toBe("https://ex/latest-mac.yml");

    const yml = [
      "version: 1.1.15",
      "files:",
      "  - url: Egan-PDF-1.1.15-arm64-mac.zip",
      "    sha512: abc123zip==",
      "    size: 136000000",
      "  - url: Egan-PDF-1.1.15-arm64.dmg",
      "    sha512: xyz789dmg==",
      "    size: 143000000",
      "path: Egan-PDF-1.1.15-arm64-mac.zip",
      "sha512: abc123zip==",
    ].join("\n");
    expect(parseSha512FromMacManifest(yml, "Egan-PDF-1.1.15-arm64-mac.zip")).toBe("abc123zip==");
    expect(parseSha512FromMacManifest(yml, "Egan%20PDF-1.1.15-arm64.dmg")).toBe("xyz789dmg==");

    expect(resolveAppBundlePath("/Applications/Egan PDF.app/Contents/MacOS/Egan PDF")).toBe(
      "/Applications/Egan PDF.app"
    );
    expect(resolveAppBundlePath("/Volumes/Egan PDF/Egan PDF.app/Contents/MacOS/Egan PDF")).toBeNull();
    expect(
      resolveAppBundlePath("/private/var/folders/x/y/AppTranslocation/abc/d/Egan PDF.app/Contents/MacOS/Egan PDF")
    ).toBeNull();

    const relResult = selectLatestReleaseForPlatform(
      [{ tag_name: "v1.1.15", assets }],
      "1.1.14",
      "darwin",
      "https://github.com/billegan235/egan-pdf/releases"
    );
    expect(relResult.macZipUrl).toBe("https://ex/Egan-PDF-1.1.15-arm64-mac.zip");
    expect(relResult.macManifestUrl).toBe("https://ex/latest-mac.yml");
  });
});
