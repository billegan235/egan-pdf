import { execFileSync, spawnSync } from "node:child_process";

const preferredIdentity = process.env.CSC_NAME?.trim() || "Egan PDF Local Signing";
let resolvedIdentity = null;

if (process.platform === "darwin") {
  try {
    const output = execFileSync("security", ["find-identity", "-v", "-p", "codesigning"], {
      encoding: "utf8",
    });
    if (output.includes(`"${preferredIdentity}"`)) {
      resolvedIdentity = preferredIdentity;
    }
  } catch {
    // Fall back to ad-hoc signing configured in electron-builder.yml
  }
}

const withDmg = process.argv.includes("--dmg");
const args = withDmg
  ? ["electron-builder", "--mac", "dmg", "zip", "--arm64", "--publish", "never"]
  : ["electron-builder", "--mac", "--dir"];
if (resolvedIdentity) {
  console.log(`[pack:mac] Using local Code Signing certificate: "${resolvedIdentity}"`);
  args.push(`-c.mac.identity=${resolvedIdentity}`);
  if (!resolvedIdentity.startsWith("Developer ID Application")) {
    args.push("-c.mac.timestamp=none");
  }
} else {
  console.log(
    `[pack:mac] Certificate "${preferredIdentity}" not found in Keychain; using ad-hoc signing ("-").`
  );
}

const result = spawnSync("npx", args, {
  stdio: "inherit",
  shell: process.platform === "win32",
});

process.exit(result.status ?? 1);
