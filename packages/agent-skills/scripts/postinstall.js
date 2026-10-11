#!/usr/bin/env node
'use strict';

/**
 * postinstall script for @yaawn/agent-skills
 *
 * Syncs the bundled `agents/` directory to `<project-root>/.agents/`.
 * Always overwrites — the package is the source of truth for these files.
 * `npm update @yaawn/agent-skills` brings in the latest versions.
 */

const fs = require('fs');
const path = require('path');

const sourceDir = path.join(__dirname, '..', 'agents');
const projectRoot = process.env.INIT_CWD || process.cwd();
const targetDir = path.join(projectRoot, '.agents');

if (!fs.existsSync(sourceDir)) {
  console.warn('[agent-skills] Source directory not found, skipping:', sourceDir);
  process.exit(0);
}

try {
  fs.cpSync(sourceDir, targetDir, { recursive: true, force: true });
  console.log(`[agent-skills] Synced .agents/ to ${targetDir}`);
} catch (err) {
  console.error('[agent-skills] Failed to sync .agents/ files:', err.message);
  process.exit(0);
}
