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
 *    `.yaawn/yaawn-definition-of-done.md` and `.yaawn/yaawn-verification-commands.md`,
 *    which are only seeded when missing so your team's answers survive updates.
 *    `.yaawn/` is meant to be committed — the install script never touches
 *    `.gitignore`.
 * 2. Runs a short interactive setup (skipped without a terminal):
 *    - asks for your team's definition-of-done tasks and adds them as a
 *      checklist to `.yaawn/yaawn-definition-of-done.md`;
 *    - asks for the commands that verify your project (lint, tests, e2e, ...)
 *      and adds them in run order to `.yaawn/yaawn-verification-commands.md`.
 *      `/yaawn-verify-executed-plan` runs exactly these commands.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const packageDir = path.join(__dirname, '..');
const projectRoot = process.env.INIT_CWD || process.cwd();

const DEFINITION_OF_DONE = 'yaawn-definition-of-done.md';
const VERIFICATION_COMMANDS = 'yaawn-verification-commands.md';

const syncTargets = [
  { source: 'agents', target: '.agents' },
  { source: 'yaawn', target: '.yaawn', seedOnly: [DEFINITION_OF_DONE, VERIFICATION_COMMANDS] },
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

const definitionOfDoneFormat = {
  parse: (line) => (line.startsWith('- [ ] ') ? line.slice('- [ ] '.length) : null),
  format: (item) => `- [ ] ${item}`,
};

// Commands are wrapped in backticks unless they contain one themselves.
const verificationCommandsFormat = {
  parse: (line) => {
    if (!line.startsWith('- ')) {
      return null;
    }
    const item = line.slice('- '.length).trim();
    const wrapped = item.match(/^`([^`]+)`$/);
    return wrapped ? wrapped[1] : item || null;
  },
  format: (command) => (command.includes('`') ? `- ${command}` : `- \`${command}\``),
};

function readListItems(filePath, { parse }) {
  return fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .map(parse)
    .filter((item) => item !== null);
}

function appendListItems(filePath, items, { format }) {
  let content = fs.readFileSync(filePath, 'utf8');
  if (!content.endsWith('\n')) {
    content += '\n';
  }
  content += items.map(format).join('\n') + '\n';
  fs.writeFileSync(filePath, content);
}

function createPrompt() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return {
    ask: (question) => new Promise((resolve) => rl.question(question, resolve)),
    close: () => rl.close(),
  };
}

async function runListSetup(ask, { fileName, listFormat, intro, currentLabel, question }) {
  const filePath = path.join(projectRoot, '.yaawn', fileName);

  if (!fs.existsSync(filePath)) {
    console.warn(`[agent-skills] .yaawn/${fileName} not found, skipping setup: ${filePath}`);
    return;
  }

  console.log('');
  for (const line of intro) {
    console.log(`[agent-skills] ${line}`);
  }
  console.log(`[agent-skills] They live in .yaawn/${fileName}.`);

  const currentItems = readListItems(filePath, listFormat);
  if (currentItems.length > 0) {
    console.log(`[agent-skills] ${currentLabel}:`);
    for (const item of currentItems) {
      console.log(`  - ${item}`);
    }
  }

  const newItems = [];
  while (true) {
    const answer = (await ask(`[agent-skills] ${question} (leave empty to finish): `)).trim();
    if (!answer) {
      break;
    }
    newItems.push(answer);
  }

  if (newItems.length === 0) {
    console.log('[agent-skills] No changes.');
    return;
  }

  appendListItems(filePath, newItems, listFormat);
  console.log(`[agent-skills] Added ${newItems.length} item(s) to .yaawn/${fileName}`);
}

function runDefinitionOfDoneSetup(ask) {
  return runListSetup(ask, {
    fileName: DEFINITION_OF_DONE,
    listFormat: definitionOfDoneFormat,
    intro: ["Hi! Let's set up your definition of done."],
    currentLabel: 'Current items',
    question: 'Add a definition-of-done item',
  });
}

function runVerificationCommandsSetup(ask) {
  return runListSetup(ask, {
    fileName: VERIFICATION_COMMANDS,
    listFormat: verificationCommandsFormat,
    intro: [
      "Now let's set up your verification commands (lint, typecheck, tests, e2e, ...).",
      '/yaawn-verify-executed-plan runs them in this order and stops at the first failure,',
      'so put the cheap ones first and e2e last.',
    ],
    currentLabel: 'Current commands',
    question: 'Add a verification command',
  });
}

async function runInteractiveSetup() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log('[agent-skills] Skipping the interactive setup (no terminal).');
    console.log(`[agent-skills] Your definition of done stays as-is: .yaawn/${DEFINITION_OF_DONE}`);
    console.log(`[agent-skills] Your verification commands stay as-is: .yaawn/${VERIFICATION_COMMANDS}`);
    return;
  }

  const prompt = createPrompt();
  try {
    await runDefinitionOfDoneSetup(prompt.ask);
    await runVerificationCommandsSetup(prompt.ask);
  } finally {
    prompt.close();
  }
}

async function main() {
  syncPayload();
  await runInteractiveSetup();
}

main().catch((err) => {
  console.error('[agent-skills] Install failed:', err.message);
});
