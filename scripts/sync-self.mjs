#!/usr/bin/env node
// Copies the agent payload (packages/workflow/agents/) to this repo's own
// .yaawn/, so the maintainer copy stays byte-identical to the published one —
// without the tests and fixtures the package does not ship either.
// Every top-level entry of the payload is mirrored; the team state next to it
// in .yaawn/ (adr/, plans/, roles/, metrics/, seeded docs, settings) is never
// touched. Run with `npm run sync:self` once a payload change is complete —
// never during a yaawn run, which executes its own scripts and prompts from
// .yaawn/ (see AGENTS.md). `npm run check:sync` only reports drift.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
export const payloadDir = path.join(repoRoot, 'packages', 'workflow', 'agents');
export const selfDir = path.join(repoRoot, '.yaawn');

// .yaawn/ entries that hold team state: a payload entry of the same name would overwrite it.
const TEAM_STATE = new Set([
  'adr',
  'plans',
  'roles',
  'metrics',
  'yaawn-settings.json',
  '.gitignore',
]);
// Local tool output the package never ships either: npm never packs
// node_modules/, where a vitest run rooted in the payload keeps its cache.
const IGNORED = new Set(['.DS_Store', 'node_modules']);
// Tests and fixtures, which the package leaves out too (its "files" list):
// .yaawn/ holds exactly what ships, so nothing in it is ever tested.
const UNSHIPPED = /\.(test|fixture)\.ts$/;

/**
 * Whether the package ships the payload file.
 * @param {string} file
 * @returns {boolean}
 */
const isShipped = (file) => !UNSHIPPED.test(file);

/**
 * Orders strings by UTF-16 code unit — the same order a bare `sort()` gives —
 * so the result is deterministic across locales.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
const compareStrings = (a, b) => {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
};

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
    const sourceFiles = new Set(filesBelow(sourceDir, entry).filter(isShipped));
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
  return drift.sort(compareStrings);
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
      filter: (file) => !IGNORED.has(path.basename(file)) && isShipped(file),
    });
  }
}

/**
 * Prints the drift between source and target; sets a failing exit code when there is any.
 * @param {string} sourceDir
 * @param {string} targetDir
 */
export function reportDrift(sourceDir, targetDir) {
  const drift = findDrift(sourceDir, targetDir);
  if (drift.length === 0) {
    process.stdout.write('.yaawn/ matches packages/workflow/agents/\n');
    return;
  }
  process.stderr.write(
    `.yaawn/ differs from packages/workflow/agents/ — run \`npm run sync:self\`:\n${drift.map((line) => `  ${line}\n`).join('')}`,
  );
  process.exitCode = 1;
}

function copyPayload() {
  syncPayload(payloadDir, selfDir);
  process.stdout.write(
    `Copied ${payloadEntries(payloadDir).join(', ')} from packages/workflow/agents/ to .yaawn/\n`,
  );
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.includes('--check')) {
    reportDrift(payloadDir, selfDir);
  } else {
    copyPayload();
  }
}
