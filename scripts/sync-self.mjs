#!/usr/bin/env node
// Copies the agent payload (packages/workflow/agents/) to this repo's own
// .yaawn/, so the maintainer copy stays byte-identical to the published one.
// Every top-level entry of the payload is mirrored; the team state next to it
// in .yaawn/ (adr/, plans/, roles/, metrics/, seeded docs, settings) is never
// touched. Run with `npm run sync:self`.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const payloadDir = path.join(repoRoot, "packages", "workflow", "agents");
export const selfDir = path.join(repoRoot, ".yaawn");

// .yaawn/ entries that hold team state: a payload entry of the same name would overwrite it.
const TEAM_STATE = new Set([
  "adr",
  "plans",
  "roles",
  "metrics",
  "yaawn-settings.json",
  ".gitignore",
]);
const IGNORED = new Set([".DS_Store"]);

/**
 * The payload's top-level entry names; throws when one would overwrite team state.
 * @param {string} sourceDir
 * @returns {string[]}
 */
export function payloadEntries(sourceDir) {
  const names = fs
    .readdirSync(sourceDir)
    .filter((name) => !IGNORED.has(name))
    .sort();
  const clash = names.find((name) => TEAM_STATE.has(name));
  if (clash !== undefined) {
    throw new Error(
      `payload entry ${clash} would overwrite team state in .yaawn/`,
    );
  }
  return names;
}

/**
 * Every file at or below relative in base, as paths relative to base with forward slashes; a missing path has none.
 * @param {string} base
 * @param {string} relative
 * @returns {string[]}
 */
function filesBelow(base, relative) {
  const full = path.join(base, relative);
  if (!fs.existsSync(full)) {
    return [];
  }
  if (!fs.statSync(full).isDirectory()) {
    return [relative];
  }
  return fs
    .readdirSync(full)
    .filter((name) => !IGNORED.has(name))
    .flatMap((name) => filesBelow(base, path.posix.join(relative, name)));
}

/**
 * The payload files that are missing, extra or different in the target, sorted.
 * @param {string} sourceDir
 * @param {string} targetDir
 * @returns {string[]}
 */
export function findDrift(sourceDir, targetDir) {
  const drift = [];
  for (const entry of payloadEntries(sourceDir)) {
    const sourceFiles = new Set(filesBelow(sourceDir, entry));
    const targetFiles = new Set(filesBelow(targetDir, entry));
    for (const file of sourceFiles) {
      if (!targetFiles.has(file)) {
        drift.push(`missing: ${file}`);
      } else if (
        !fs
          .readFileSync(path.join(sourceDir, file))
          .equals(fs.readFileSync(path.join(targetDir, file)))
      ) {
        drift.push(`differs: ${file}`);
      }
    }
    for (const file of targetFiles) {
      if (!sourceFiles.has(file)) {
        drift.push(`extra: ${file}`);
      }
    }
  }
  return drift.sort();
}

/**
 * Replaces each payload entry in the target with the source's copy.
 * @param {string} sourceDir
 * @param {string} targetDir
 */
export function syncPayload(sourceDir, targetDir) {
  for (const entry of payloadEntries(sourceDir)) {
    const target = path.join(targetDir, entry);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.join(sourceDir, entry), target, {
      recursive: true,
      filter: (file) => !IGNORED.has(path.basename(file)),
    });
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  syncPayload(payloadDir, selfDir);
  process.stdout.write(
    `Copied ${payloadEntries(payloadDir).join(", ")} from packages/workflow/agents/ to .yaawn/\n`,
  );
}
