#!/usr/bin/env node
'use strict';

/**
 * Install script for @yaawn/agent-skills
 *
 * Syncs the bundled payload directories to the project root:
 * - `agents/` -> `<project-root>/.agents/`
 * - `docs/`   -> `<project-root>/docs/`
 * - `github/` -> `<project-root>/.github/`
 * Always overwrites — the package is the source of truth for these files.
 * Run it after installing or updating the package:
 *
 *   npx @yaawn/agent-skills
 */

const fs = require('fs');
const path = require('path');

const packageDir = path.join(__dirname, '..');
const projectRoot = process.env.INIT_CWD || process.cwd();

const syncTargets = [
  { source: 'agents', target: '.agents' },
  { source: 'docs', target: 'docs' },
  { source: 'github', target: '.github' },
];

for (const { source, target } of syncTargets) {
  const sourceDir = path.join(packageDir, source);
  const targetDir = path.join(projectRoot, target);

  if (!fs.existsSync(sourceDir)) {
    console.warn(`[agent-skills] Source directory not found, skipping: ${sourceDir}`);
    continue;
  }

  try {
    fs.cpSync(sourceDir, targetDir, { recursive: true, force: true });
    console.log(`[agent-skills] Synced ${source}/ to ${targetDir}`);
  } catch (err) {
    console.error(`[agent-skills] Failed to sync ${source}/ files:`, err.message);
  }
}
