#!/usr/bin/env node
"use strict";

/**
 * Launcher for @yaawn/agent-skills (`npx @yaawn/agent-skills`).
 *
 * The installer itself is a Go binary shipped in a per-platform optional
 * dependency (`@yaawn/agent-skills-<platform>`). This shim finds the binary
 * for the current platform and runs it with the package root, so the binary
 * can read the bundled config and payload.
 */

const path = require("path");
const { spawnSync } = require("child_process");

const PLATFORM_KEYS = {
  "darwin/arm64": "darwin-arm64",
  "darwin/x64": "darwin-x64",
  "linux/x64": "linux-x64",
  "linux/arm64": "linux-arm64",
  "win32/x64": "win32-x64",
};

const currentPlatform = `${process.platform}/${process.arch}`;

function fail(message) {
  process.stderr.write(`agent-skills: ${message}\n`);
  process.exit(1);
}

function resolveBinary() {
  const platformKey = PLATFORM_KEYS[currentPlatform];
  if (!platformKey) {
    fail(
      `unsupported platform ${currentPlatform} — supported: ${Object.keys(PLATFORM_KEYS).join(", ")}`,
    );
  }
  const platformPackage = `@yaawn/agent-skills-${platformKey}`;
  try {
    const manifest = require.resolve(`${platformPackage}/package.json`);
    const fileName =
      process.platform === "win32" ? "agent-skills.exe" : "agent-skills";
    return path.join(path.dirname(manifest), "bin", fileName);
  } catch {
    fail(
      `installer binary package ${platformPackage} is not installed — it may be missing from the registry or skipped by --no-optional`,
    );
  }
}

const binary = resolveBinary();

const packageRoot = path.join(__dirname, "..");
const result = spawnSync(
  binary,
  ["--package-root", packageRoot, ...process.argv.slice(2)],
  {
    stdio: "inherit",
  },
);

if (result.error)
  fail(`could not start the installer (${result.error.message})`);
if (result.signal) process.kill(process.pid, result.signal);
process.exit(result.status === null ? 1 : result.status);
