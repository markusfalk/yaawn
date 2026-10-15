#!/usr/bin/env node
// Builds the Go installer for every supported platform, writes one npm
// package per platform, and publishes them followed by the main package.
// Usage: npm run release:installer [-- --dry-run]

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CLI_DIR = join(PACKAGE_ROOT, "cli");
const NPM_DIR = join(PACKAGE_ROOT, "npm");
const BINARY_NAME = "agent-skills";

const PLATFORMS = [
  { key: "darwin-arm64", goos: "darwin", goarch: "arm64", os: "darwin", cpu: "arm64" },
  { key: "darwin-x64", goos: "darwin", goarch: "amd64", os: "darwin", cpu: "x64" },
  { key: "linux-x64", goos: "linux", goarch: "amd64", os: "linux", cpu: "x64" },
  { key: "linux-arm64", goos: "linux", goarch: "arm64", os: "linux", cpu: "arm64" },
  { key: "win32-x64", goos: "windows", goarch: "amd64", os: "win32", cpu: "x64" },
];

function readMainPackage() {
  return JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8"));
}

function run(command, args, options) {
  try {
    execFileSync(command, args, { stdio: "inherit", ...options });
  } catch {
    console.error(`release failed: ${command} ${args.join(" ")}`);
    process.exit(1);
  }
}

function binaryFileName(platform) {
  return platform.goos === "windows" ? `${BINARY_NAME}.exe` : BINARY_NAME;
}

function buildBinary(platform, platformDir) {
  const output = join(platformDir, "bin", binaryFileName(platform));
  run("go", ["build", "-trimpath", "-ldflags", "-s -w", "-o", output, "./cmd/agent-skills"], {
    cwd: CLI_DIR,
    env: { ...process.env, CGO_ENABLED: "0", GOOS: platform.goos, GOARCH: platform.goarch },
  });
}

function writePlatformManifest(platform, platformDir, mainPackage) {
  const manifest = {
    name: `${mainPackage.name}-${platform.key}`,
    version: mainPackage.version,
    description: `The ${platform.key} binary for ${mainPackage.name}.`,
    license: "MIT",
    os: [platform.os],
    cpu: [platform.cpu],
    files: ["bin/"],
    preferUnplugged: true,
    publishConfig: { access: "public" },
  };
  writeFileSync(join(platformDir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

function publish(directory, dryRun) {
  const args = dryRun ? ["publish", "--dry-run"] : ["publish"];
  run("npm", args, { cwd: directory });
}

function main() {
  const dryRun = process.argv.slice(2).includes("--dry-run");
  const mainPackage = readMainPackage();

  for (const platform of PLATFORMS) {
    const platformDir = join(NPM_DIR, platform.key);
    mkdirSync(join(platformDir, "bin"), { recursive: true });
    buildBinary(platform, platformDir);
    writePlatformManifest(platform, platformDir, mainPackage);
  }

  for (const platform of PLATFORMS) {
    publish(join(NPM_DIR, platform.key), dryRun);
  }
  publish(PACKAGE_ROOT, dryRun);
}

main();
