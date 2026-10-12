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
 *    In a terminal this step is shown as the sleeping-dog animation from the
 *    yaawn landing page, with colored output.
 * 2. Runs a short interactive setup with keyboard-driven prompts (skipped
 *    without a terminal or with --yes):
 *    - asks for your team's definition-of-done tasks and adds them as a
 *      checklist to `.yaawn/yaawn-definition-of-done.md`;
 *    - asks for the commands that verify your project and adds them in
 *      run order to `.yaawn/yaawn-verification-commands.md`.
 *      `/yaawn-verify-executed-plan` runs exactly these commands.
 *
 * The task list lives in `install-tasks.json` next to this script:
 * which payload directories to sync (and which files are seed-only).
 * Edit the JSON to change what the install does — the logic in this
 * file stays untouched.
 */

const fs = require('fs');
const path = require('path');
const { createUi } = require('./ui');

const packageDir = path.join(__dirname, '..');
const projectRoot = process.env.INIT_CWD || process.cwd();
const pkg = require('../package.json');

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

const DEFINITION_OF_DONE = 'yaawn-definition-of-done.md';
const VERIFICATION_COMMANDS = 'yaawn-verification-commands.md';

// Loads install-tasks.json, the data that describes what the install
// does (see the header comment). Fails loudly on a missing or invalid
// file — a broken task list means a broken install.
function loadTasks() {
  const tasksPath = path.join(__dirname, 'install-tasks.json');
  let tasks;
  try {
    tasks = JSON.parse(fs.readFileSync(tasksPath, 'utf8'));
  } catch (err) {
    console.error(`[agent-skills] Could not load ${tasksPath}: ${err.message}`);
    process.exit(1);
  }

  const isStringArray = (value) =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');
  const problems = [];
  const targets = Array.isArray(tasks.syncTargets) ? tasks.syncTargets : [];
  if (targets.length === 0) {
    problems.push('"syncTargets" must be a non-empty array');
  }
  targets.forEach((target, index) => {
    const entry = target || {};
    if (typeof entry.source !== 'string' || typeof entry.target !== 'string') {
      problems.push(`syncTargets[${index}] needs "source" and "target"`);
    }
    if (entry.seedOnly !== undefined && !isStringArray(entry.seedOnly)) {
      problems.push(`syncTargets[${index}] "seedOnly" must be a string array`);
    }
  });
  if (problems.length > 0) {
    console.error(`[agent-skills] Invalid ${tasksPath}:`);
    for (const problem of problems) {
      console.error(`[agent-skills] - ${problem}`);
    }
    process.exit(1);
  }

  tasks.syncTargets = targets.map((target) => ({ seedOnly: [], ...target }));
  return tasks;
}

const tasks = loadTasks();

function parseFlags(argv) {
  const flags = { help: false, version: false, yes: false, noColor: false, noMotion: false };
  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '-v' || arg === '--version') {
      flags.version = true;
    } else if (arg === '-y' || arg === '--yes') {
      flags.yes = true;
    } else if (arg === '--no-color') {
      flags.noColor = true;
    } else if (arg === '--no-motion') {
      flags.noMotion = true;
    }
  }
  return flags;
}

function printHelp() {
  console.log(`@yaawn/agent-skills v${pkg.version} — installs .agents/ skills, .yaawn/ config and .github/ issue templates

Usage:
  npx @yaawn/agent-skills [options]

Options:
  -y, --yes        Skip the interactive setup
      --no-color   Disable colored output (NO_COLOR is respected too)
      --no-motion  Print a static summary instead of the animation
  -v, --version    Print the version
  -h, --help       Show this help

Keyboard controls in the interactive setup:
  up/down or k/j   move
  space            toggle an option
  a / i            toggle all / invert
  enter            confirm
  esc              skip the setup
  ctrl+c           cancel the install`);
}

function buildSteps() {
  return tasks.syncTargets.map((target) => ({
    ...target,
    label: `sync ${target.target}`,
    sourceDir: path.join(packageDir, target.source),
    targetDir: path.join(projectRoot, target.target),
    ok: null,
    skipped: false,
    error: null,
  }));
}

function syncPayload(steps) {
  for (const step of steps) {
    if (!fs.existsSync(step.sourceDir)) {
      step.skipped = true;
      step.ok = true;
      continue;
    }

    try {
      fs.cpSync(step.sourceDir, step.targetDir, {
        recursive: true,
        force: true,
        filter: (src, dest) =>
          !(step.seedOnly.includes(path.basename(src)) && fs.existsSync(dest)),
      });
      step.ok = true;
    } catch (err) {
      step.ok = false;
      step.error = err.message;
    }
  }
}

function reportStep(ui, step, includeSuccess) {
  if (step.skipped) {
    ui.log.warn(`Source directory not found, skipping: ${step.sourceDir}`);
  } else if (step.ok === false) {
    ui.log.error(`Failed to sync ${step.source}/ files: ${step.error}`);
  } else if (includeSuccess) {
    ui.log.success(`Synced ${step.source}/ to ${step.targetDir}`);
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

function normalizeItem(item) {
  return item.replace(/`/g, '').trim().toLowerCase();
}

// Collects free-form items with the keyboard text prompt. Enter adds
// an item, an empty enter finishes the loop, esc aborts the whole
// setup (returns null).
async function runCustomItemLoop(ui, { message, placeholder, isDuplicate }) {
  const collected = [];
  while (true) {
    const answer = await ui.text({
      message,
      placeholder,
      hint: 'enter to add, empty to finish, esc to skip setup',
    });
    if (answer === null) {
      return null;
    }
    const item = answer.trim();
    if (item === '') {
      return collected;
    }
    if (isDuplicate(item)) {
      ui.note(`Already listed: ${item}`);
      continue;
    }
    collected.push(item);
    ui.log.success(item);
  }
}

function saveItems(ui, filePath, fileName, items, listFormat) {
  if (items.length === 0) {
    ui.log.step('No changes.');
    return false;
  }
  appendListItems(filePath, items, listFormat);
  ui.log.success(`Added ${items.length} item(s) to .yaawn/${fileName}`);
  return false;
}

async function runDefinitionOfDoneSetup(ui) {
  const filePath = path.join(projectRoot, '.yaawn', DEFINITION_OF_DONE);

  if (!fs.existsSync(filePath)) {
    ui.log.warn(`.yaawn/${DEFINITION_OF_DONE} not found, skipping setup: ${filePath}`);
    return false;
  }

  ui.section('Definition of done');
  ui.note('Tasks your team requires before work counts as done.');
  ui.note(`They live in .yaawn/${DEFINITION_OF_DONE} and survive updates.`);

  const currentItems = readListItems(filePath, definitionOfDoneFormat);
  if (currentItems.length > 0) {
    ui.note('Current items:');
    for (const item of currentItems) {
      ui.note(`- ${item}`);
    }
  } else {
    ui.note('No items yet.');
  }

  const present = new Set(currentItems.map(normalizeItem));

  const custom = await runCustomItemLoop(ui, {
    message: 'Enter a task',
    placeholder: 'e.g. Changelog entry written',
    isDuplicate: (item) => present.has(normalizeItem(item)),
  });
  if (custom === null) {
    return true;
  }

  return saveItems(ui, filePath, DEFINITION_OF_DONE, custom, definitionOfDoneFormat);
}

async function runVerificationCommandsSetup(ui) {
  const filePath = path.join(projectRoot, '.yaawn', VERIFICATION_COMMANDS);

  if (!fs.existsSync(filePath)) {
    ui.log.warn(`.yaawn/${VERIFICATION_COMMANDS} not found, skipping setup: ${filePath}`);
    return false;
  }

  ui.section('Verification commands');
  ui.note('Commands /yaawn-verify-executed-plan runs in this order, stopping at the first failure.');
  ui.note('Put the cheap ones first (lint, typecheck, tests) and e2e last.');
  ui.note(`They live in .yaawn/${VERIFICATION_COMMANDS}.`);

  const currentItems = readListItems(filePath, verificationCommandsFormat);
  if (currentItems.length > 0) {
    ui.note('Current commands:');
    for (const item of currentItems) {
      ui.note(`- ${item}`);
    }
  }

  const present = new Set(currentItems.map(normalizeItem));

  const custom = await runCustomItemLoop(ui, {
    message: 'Enter a verification command',
    placeholder: 'e.g. npm run lint && npm test',
    isDuplicate: (item) => present.has(normalizeItem(item)),
  });
  if (custom === null) {
    return true;
  }

  return saveItems(ui, filePath, VERIFICATION_COMMANDS, custom, verificationCommandsFormat);
}

async function runInteractiveSetup(ui) {
  if (await runDefinitionOfDoneSetup(ui)) {
    return true;
  }
  return runVerificationCommandsSetup(ui);
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const ui = createUi({
    color: !flags.noColor,
    motion: !flags.noMotion,
    interactive,
  });

  if (flags.help) {
    printHelp();
    return;
  }
  if (flags.version) {
    console.log(pkg.version);
    return;
  }

  try {
    const steps = buildSteps();
    if (interactive) {
      ui.intro(pkg.version);
      const animator = ui.createSyncAnimator(steps);
      syncPayload(steps);
      await animator.finish();
      for (const step of steps) {
        reportStep(ui, step, false);
      }
      if (flags.yes) {
        ui.log.step('Skipping the interactive setup (--yes).');
      } else {
        const cancelled = await runInteractiveSetup(ui);
        if (cancelled) {
          ui.note('Setup skipped — you can add items by hand in .yaawn/ anytime.');
        }
      }
      ui.outro();
    } else {
      syncPayload(steps);
      for (const step of steps) {
        reportStep(ui, step, true);
      }
      ui.log.step('Skipping the interactive setup (no terminal).');
      ui.log.step(`Your definition of done stays as-is: .yaawn/${DEFINITION_OF_DONE}`);
      ui.log.step(`Your verification commands stay as-is: .yaawn/${VERIFICATION_COMMANDS}`);
    }
  } finally {
    ui.restore();
  }
}

main()
  .then(() => {
    if (interactive) {
      process.exit(0);
    }
  })
  .catch((err) => {
    console.error('[agent-skills] Install failed:', err.message);
    if (interactive) {
      process.exit(0);
    }
  });
