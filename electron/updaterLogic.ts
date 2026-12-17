export interface GithubAsset {
  name: string;
  browser_download_url: string;
}

export interface GithubReleaseRecord {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GithubAsset[];
}

export interface GithubReleaseCheckResult {
  updateAvailable: boolean;
  latestVersion: string;
  downloadUrl: string;
  releaseNotes?: string;
  latestRepoVersion?: string;
  missingPlatformAsset?: boolean;
  macZipUrl?: string;
  macManifestUrl?: string;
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

/** Returns the direct binary installer URL strictly matching the current OS, or null if absent. */
export function pickPlatformReleaseAssetUrl(
  assets: GithubAsset[],
  platform: string
): string | null {
  if (platform === "win32") {
    const exe = assets.find((a) => /\.exe$/i.test(a.name) && !/blockmap/i.test(a.name));
    return exe ? exe.browser_download_url : null;
  }
  if (platform === "darwin") {
    const dmg = assets.find((a) => /\.dmg$/i.test(a.name) && !/blockmap/i.test(a.name));
    if (dmg) return dmg.browser_download_url;
    const zip = assets.find(
      (a) => /\.zip$/i.test(a.name) && /(mac|darwin)/i.test(a.name) && !/blockmap/i.test(a.name)
    );
    return zip ? zip.browser_download_url : null;
  }
  return null;
}

/** Returns the macOS zip URL used for in-app self-updates, or null if absent. */
export function pickPlatformMacZipUrl(assets: GithubAsset[]): string | null {
  const zip = assets.find(
    (a) => /\.zip$/i.test(a.name) && /(mac|darwin)/i.test(a.name) && !/blockmap/i.test(a.name)
  );
  return zip ? zip.browser_download_url : null;
}

/** Returns the latest-mac.yml manifest URL if present on a GitHub release. */
export function pickMacManifestUrl(assets: GithubAsset[]): string | null {
  const yml = assets.find((a) => /^latest-mac\.yml$/i.test(a.name.trim()));
  return yml ? yml.browser_download_url : null;
}

function normalizeAssetName(name: string): string {
  try {
    return decodeURIComponent(name.trim()).replace(/[\s+]+/g, "-").toLowerCase();
  } catch {
    return name.trim().replace(/[\s+]+/g, "-").toLowerCase();
  }
}

/** Parses the SHA-512 base64 digest from latest-mac.yml for a target macOS archive. */
export function parseSha512FromMacManifest(
  yamlText: string,
  expectedFileName?: string
): string | null {
  const lines = yamlText.replace(/\r\n/g, "\n").split("\n");
  const normalizedExpected = expectedFileName ? normalizeAssetName(expectedFileName) : null;

  let currentFileUrl: string | null = null;
  let currentFileSha: string | null = null;
  let topPath: string | null = null;
  let topSha: string | null = null;
  let inFiles = false;

  const commitFileEntry = (): string | null => {
    if (
      normalizedExpected &&
      currentFileUrl &&
      currentFileSha &&
      normalizeAssetName(currentFileUrl) === normalizedExpected
    ) {
      return currentFileSha;
    }
    return null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (/^files:\s*$/i.test(trimmed)) {
      inFiles = true;
      currentFileUrl = null;
      currentFileSha = null;
      continue;
    }

    if (inFiles && !rawLine.startsWith(" ") && !rawLine.startsWith("\t") && !trimmed.startsWith("-")) {
      const matched = commitFileEntry();
      if (matched) return matched;
      inFiles = false;
    }

    if (inFiles) {
      const urlMatch = trimmed.match(/^-?\s*url:\s*['"]?(.+?)['"]?\s*$/i);
      if (urlMatch) {
        const matched = commitFileEntry();
        if (matched) return matched;
        currentFileUrl = urlMatch[1];
        currentFileSha = null;
        continue;
      }
      const shaMatch = trimmed.match(/^sha512:\s*['"]?([A-Za-z0-9+/=]+)['"]?\s*$/i);
      if (shaMatch) {
        currentFileSha = shaMatch[1];
        const matched = commitFileEntry();
        if (matched) return matched;
      }
      continue;
    }

    const pathMatch = trimmed.match(/^path:\s*['"]?(.+?)['"]?\s*$/i);
    if (pathMatch) {
      topPath = pathMatch[1];
      continue;
    }
    const topShaMatch = trimmed.match(/^sha512:\s*['"]?([A-Za-z0-9+/=]+)['"]?\s*$/i);
    if (topShaMatch) {
      topSha = topShaMatch[1];
    }
  }

  const matchedTail = commitFileEntry();
  if (matchedTail) return matchedTail;

  if (!normalizedExpected || !topPath || normalizeAssetName(topPath) === normalizedExpected) {
    return topSha;
  }
  return null;
}

/**
 * Resolves the outermost `.app` bundle path from `process.execPath`, returning null
 * if running outside a writable bundle (e.g. inside a read-only DMG volume or AppTranslocation).
 */
export function resolveAppBundlePath(execPath: string): string | null {
  if (!execPath || !execPath.trim()) return null;
  const normalized = execPath.replace(/\\/g, "/");
  if (/^\/Volumes\//i.test(normalized) || /\/AppTranslocation\//i.test(normalized)) {
    return null;
  }
  const match = normalized.match(/^(.+?\.app)(?:\/|$)/i);
  return match ? match[1] : null;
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
  return pickPlatformReleaseAssetUrl(assets, platform) ?? fallbackHtmlUrl;
}

function parseReleaseVersion(rel: GithubReleaseRecord, fallbackVersion: string): string {
  const rawTag = rel.tag_name || rel.name || fallbackVersion;
  return rawTag.replace(/^v/i, "").trim() || fallbackVersion;
}

/**
 * Scans GitHub releases and selects only the newest non-draft, non-prerelease
 * release that actually contains a native installer asset for `platform`.
 */
export function selectLatestReleaseForPlatform(
  releases: GithubReleaseRecord[],
  currentVersion: string,
  platform: string,
  fallbackReleasesUrl: string
): GithubReleaseCheckResult {
  const stableReleases = releases.filter((r) => !r.draft && !r.prerelease);
  if (stableReleases.length === 0) {
    return {
      updateAvailable: false,
      latestVersion: currentVersion,
      downloadUrl: fallbackReleasesUrl,
    };
  }

  let newestRepoRelease = stableReleases[0];
  let newestRepoVersion = parseReleaseVersion(newestRepoRelease, currentVersion);
  for (const rel of stableReleases) {
    const ver = parseReleaseVersion(rel, currentVersion);
    if (compareSemver(ver, newestRepoVersion) > 0) {
      newestRepoVersion = ver;
      newestRepoRelease = rel;
    }
  }

  let bestMatch: { version: string; assetUrl: string; release: GithubReleaseRecord } | null = null;
  for (const rel of stableReleases) {
    const assetUrl = pickPlatformReleaseAssetUrl(rel.assets ?? [], platform);
    if (!assetUrl) continue;
    const ver = parseReleaseVersion(rel, currentVersion);
    if (!bestMatch || compareSemver(ver, bestMatch.version) > 0) {
      bestMatch = { version: ver, assetUrl, release: rel };
    }
  }

  if (!bestMatch) {
    return {
      updateAvailable: false,
      latestVersion: currentVersion,
      downloadUrl: fallbackReleasesUrl,
      latestRepoVersion: newestRepoVersion,
      missingPlatformAsset: compareSemver(newestRepoVersion, currentVersion) > 0,
    };
  }

  const updateAvailable = compareSemver(bestMatch.version, currentVersion) > 0;
  const missingPlatformAsset =
    !updateAvailable && compareSemver(newestRepoVersion, bestMatch.version) > 0;

  const assets = bestMatch.release.assets ?? [];
  return {
    updateAvailable,
    latestVersion: bestMatch.version,
    downloadUrl: bestMatch.assetUrl,
    releaseNotes: bestMatch.release.body,
    latestRepoVersion: newestRepoVersion,
    missingPlatformAsset,
    ...(platform === "darwin"
      ? {
          macZipUrl: pickPlatformMacZipUrl(assets) ?? undefined,
          macManifestUrl: pickMacManifestUrl(assets) ?? undefined,
        }
      : {}),
  };
}

export async function checkGithubLatestRelease(
  owner: string,
  repo: string,
  currentVersion: string,
  platform: string,
  fetchFn: typeof fetch = fetch
): Promise<GithubReleaseCheckResult> {
  const releasesBase = `https://github.com/${owner}/${repo}/releases`;
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=20`;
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
      downloadUrl: releasesBase,
    };
  }

  if (!res.ok) {
    throw new Error(`GitHub release check failed (${res.status})`);
  }

  const payload = (await res.json()) as GithubReleaseRecord | GithubReleaseRecord[];
  const list = Array.isArray(payload) ? payload : [payload];
  return selectLatestReleaseForPlatform(list, currentVersion, platform, releasesBase);
}
