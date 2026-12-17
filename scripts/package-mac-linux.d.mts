export interface BundleFileEntry {
  src: string;
  hfs: string;
  exec: boolean;
}

export interface BundleLinkEntry {
  hfs: string;
  target: string;
}

export interface CollectedBundleEntries {
  dirs: string[];
  files: BundleFileEntry[];
  links: BundleLinkEntry[];
}

export interface ReleaseAssetInfo {
  url: string;
  sha512: string;
  size: number;
}

export function collectBundleEntries(srcRoot: string, destRoot: string): CollectedBundleEntries;

export function buildLatestMacYml(params: {
  version: string;
  zipInfo: ReleaseAssetInfo;
  dmgInfo: ReleaseAssetInfo;
  releaseDate: string;
}): string;
