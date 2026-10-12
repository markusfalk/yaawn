#!/usr/bin/env node
'use strict';

/**
 * Install script for @yaawn/agent-skills
 *
 * Run it after installing or updating the package:
 *
 *   npx @yaawn/agent-skills
 *
 * What it does:
 * 1. Syncs the bundled payload directories to the project root:
 *    - `agents/` -> `<project-root>/.agents/`
 *    - `yaawn/`  -> `<project-root>/.yaawn/`
 *    - `github/` -> `<project-root>/.github/`
 *    Everything is overwritten — the package is the source of truth — except
 *    `.yaawn/yaawn-definition-of-done.md`, which is only seeded when missing
 *    so your team's answers survive updates.
 * 2. Adds `.yaawn/` to the project's `.gitignore` when missing — plans, logs,
 *    and the definition of done stay local to the machine.
 * 3. Runs a short interactive setup (skipped without a terminal): asks for
 *    your team's definition-of-done tasks and adds them as a checklist to
 *    `.yaawn/yaawn-definition-of-done.md`.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const packageDir = path.join(__dirname, '..');
const projectRoot = process.env.INIT_CWD || process.cwd();

const DEFINITION_OF_DONE = 'yaawn-definition-of-done.md';
const GITIGNORE_ENTRY = '.yaawn';

const syncTargets = [
  { source: 'agents', target: '.agents' },
  { source: 'yaawn', target: '.yaawn', seedOnly: [DEFINITION_OF_DONE] },
  { source: 'github', target: '.github' },
];

function syncPayload() {
  for (const { source, target, seedOnly = [] } of syncTargets) {
    const sourceDir = path.join(packageDir, source);
    const targetDir = path.join(projectRoot, target);

    if (!fs.existsSync(sourceDir)) {
      console.warn(`[agent-skills] Source directory not found, skipping: ${sourceDir}`);
      continue;
    }

    try {
      fs.cpSync(sourceDir, targetDir, {
        recursive: true,
        force: true,
        filter: (src, dest) =>
          !(seedOnly.includes(path.basename(src)) && fs.existsSync(dest)),
      });
      console.log(`[agent-skills] Synced ${source}/ to ${targetDir}`);
    } catch (err) {
      console.error(`[agent-skills] Failed to sync ${source}/ files:`, err.message);
    }
  }
}

function ensureGitignoreEntry() {
  const gitignorePath = path.join(projectRoot, '.gitignore');

  try {
    const existing = fs.existsSync(gitignorePath)
      ? fs.readFileSync(gitignorePath, 'utf8')
      : '';
    const entries = existing.split('\n').map((line) => line.trim());
    if (
      entries.includes(GITIGNORE_ENTRY) ||
      entries.includes(`/${GITIGNORE_ENTRY}`)
    ) {
      console.log(`[agent-skills] .gitignore already covers ${GITIGNORE_ENTRY}/`);
      return;
    }

    const entry =
      existing.length === 0
        ? `# yaawn\n${GITIGNORE_ENTRY}\n`
        : `${existing.endsWith('\n') ? '' : '\n'}\n# yaawn\n${GITIGNORE_ENTRY}\n`;
    fs.appendFileSync(gitignorePath, entry);
    console.log(`[agent-skills] Added ${GITIGNORE_ENTRY}/ to ${gitignorePath}`);
  } catch (err) {
    console.error('[agent-skills] Failed to update .gitignore:', err.message);
  }
}

function readChecklistItems(filePath) {
  return fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('- [ ] '))
    .map((line) => line.slice('- [ ] '.length));
}

function appendChecklistItems(filePath, items) {
  let content = fs.readFileSync(filePath, 'utf8');
  if (!content.endsWith('\n')) {
    content += '\n';
  }
  content += items.map((item) => `- [ ] ${item}`).join('\n') + '\n';
  fs.writeFileSync(filePath, content);
}

async function runDefinitionOfDoneSetup() {
  const dodPath = path.join(projectRoot, '.yaawn', DEFINITION_OF_DONE);

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log('[agent-skills] Skipping the interactive setup (no terminal).');
    console.log(`[agent-skills] Your definition of done stays as-is: .yaawn/${DEFINITION_OF_DONE}`);
    return;
  }

  if (!fs.existsSync(dodPath)) {
    console.warn(`[agent-skills] Definition of done not found, skipping setup: ${dodPath}`);
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (question) => new Promise((resolve) => rl.question(question, resolve));

  console.log('');
  console.log("[agent-skills] Hi! Let's set up your definition of done.");
  console.log(`[agent-skills] Your checklist lives in .yaawn/${DEFINITION_OF_DONE}.`);

  const currentItems = readChecklistItems(dodPath);
  if (currentItems.length > 0) {
    console.log('[agent-skills] Current items:');
    for (const item of currentItems) {
      console.log(`  - ${item}`);
    }
  }

  const newItems = [];
  while (true) {
    const answer = (await ask('[agent-skills] Add a definition-of-done item (leave empty to finish): ')).trim();
    if (!answer) {
      break;
    }
    newItems.push(answer);
  }
  rl.close();

  if (newItems.length === 0) {
    console.log('[agent-skills] No changes.');
    return;
  }

  appendChecklistItems(dodPath, newItems);
  console.log(`[agent-skills] Added ${newItems.length} item(s) to .yaawn/${DEFINITION_OF_DONE}`);
}

async function main() {
  syncPayload();
  ensureGitignoreEntry();
  await runDefinitionOfDoneSetup();
}

main().catch((err) => {
  console.error('[agent-skills] Install failed:', err.message);
});
