import { describe, expect, it, vi } from "vitest";
import {
  checkGithubLatestRelease,
  compareSemver,
  pickReleaseDownloadUrl,
} from "../electron/updaterLogic";

describe("updaterLogic", () => {
  it("compares semver strings with optional v prefix", () => {
    expect(compareSemver("1.0.1", "1.0.0")).toBeGreaterThan(0);
    expect(compareSemver("v1.2.0", "1.1.9")).toBeGreaterThan(0);
    expect(compareSemver("v1.0.0", "1.0.0")).toBe(0);
    expect(compareSemver("1.0.0", "1.1.0")).toBeLessThan(0);
  });

  it("picks the right platform installer asset or falls back to release URL", () => {
    const assets = [
      { name: "Egan-PDF-Setup-1.1.0.exe.blockmap", browser_download_url: "https://ex/blockmap" },
      { name: "Egan-PDF-Setup-1.1.0.exe", browser_download_url: "https://ex/win.exe" },
      { name: "Egan-PDF-1.1.0-arm64.dmg", browser_download_url: "https://ex/mac.dmg" },
    ];
    expect(pickReleaseDownloadUrl(assets, "win32", "https://ex/rel")).toBe("https://ex/win.exe");
    expect(pickReleaseDownloadUrl(assets, "darwin", "https://ex/rel")).toBe("https://ex/mac.dmg");
    expect(pickReleaseDownloadUrl([], "darwin", "https://ex/rel")).toBe("https://ex/rel");
  });

  it("checks GitHub latest release cleanly with mocked fetch", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          tag_name: "v1.1.0",
          html_url: "https://github.com/billegan235/egan-pdf/releases/tag/v1.1.0",
          assets: [
            {
              name: "Egan-PDF-1.1.0-arm64.dmg",
              browser_download_url: "https://github.com/billegan235/egan-pdf/releases/download/v1.1.0/Egan-PDF-1.1.0-arm64.dmg",
            },
          ],
        }),
        { status: 200 }
      );
    });

    const res = await checkGithubLatestRelease(
      "billegan235",
      "egan-pdf",
      "1.0.0",
      "darwin",
      mockFetch as unknown as typeof fetch
    );
    expect(res.updateAvailable).toBe(true);
    expect(res.latestVersion).toBe("1.1.0");
    expect(res.downloadUrl).toContain(".dmg");

    const sameRes = await checkGithubLatestRelease(
      "billegan235",
      "egan-pdf",
      "1.1.0",
      "darwin",
      mockFetch as unknown as typeof fetch
    );
    expect(sameRes.updateAvailable).toBe(false);
  });
});
