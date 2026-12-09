export interface GithubAsset {
  name: string;
  browser_download_url: string;
}

export interface GithubReleaseCheckResult {
  updateAvailable: boolean;
  latestVersion: string;
  downloadUrl: string;
  releaseNotes?: string;
}

/**
 * Compares two semver strings (with optional leading 'v' and prerelease suffix).
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (ver: string): number[] => {
    const clean = ver.trim().replace(/^v/i, "").split("-")[0];
    return clean.split(".").map((n) => {
      const parsed = parseInt(n, 10);
      return Number.isNaN(parsed) ? 0 : parsed;
    });
  };
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

/**
 * Picks the best direct installer asset URL for the current platform,
 * falling back to the release page URL if no matching asset is attached.
 */
export function pickReleaseDownloadUrl(
  assets: GithubAsset[],
  platform: string,
  fallbackHtmlUrl: string
): string {
  if (platform === "win32") {
    const exe = assets.find((a) => /\.exe$/i.test(a.name) && !/blockmap/i.test(a.name));
    if (exe) return exe.browser_download_url;
  } else if (platform === "darwin") {
    const dmg = assets.find((a) => /\.dmg$/i.test(a.name) && !/blockmap/i.test(a.name));
    if (dmg) return dmg.browser_download_url;
    const zip = assets.find((a) => /\.zip$/i.test(a.name) && /mac/i.test(a.name));
    if (zip) return zip.browser_download_url;
  }
  return fallbackHtmlUrl;
}

export async function checkGithubLatestRelease(
  owner: string,
  repo: string,
  currentVersion: string,
  platform: string,
  fetchFn: typeof fetch = fetch
): Promise<GithubReleaseCheckResult> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;
  const res = await fetchFn(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "EganPDF-Updater",
    },
  });

  if (res.status === 404) {
    return {
      updateAvailable: false,
      latestVersion: currentVersion,
      downloadUrl: `https://github.com/${owner}/${repo}/releases`,
    };
  }

  if (!res.ok) {
    throw new Error(`GitHub release check failed (${res.status})`);
  }

  const data = (await res.json()) as {
    tag_name?: string;
    name?: string;
    body?: string;
    html_url?: string;
    assets?: GithubAsset[];
  };

  const rawTag = data.tag_name || data.name || currentVersion;
  const latestVersion = rawTag.replace(/^v/i, "");
  const fallbackUrl = data.html_url || `https://github.com/${owner}/${repo}/releases`;
  const downloadUrl = pickReleaseDownloadUrl(data.assets ?? [], platform, fallbackUrl);
  const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;

  return {
    updateAvailable,
    latestVersion,
    downloadUrl,
    releaseNotes: data.body,
  };
}
