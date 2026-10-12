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
 *    - detects the scripts in your package.json and asks which ones verify
 *      your project (lint, tests, e2e, ...), then adds them in run order to
 *      `.yaawn/yaawn-verification-commands.md`.
 *      `/yaawn-verify-executed-plan` runs exactly these commands.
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

const syncTargets = [
  { source: 'agents', target: '.agents', seedOnly: [] },
  {
    source: 'yaawn',
    target: '.yaawn',
    seedOnly: [DEFINITION_OF_DONE, VERIFICATION_COMMANDS],
  },
  { source: 'github', target: '.github', seedOnly: [] },
];

const DEFINITION_OF_DONE_PRESETS = [
  'Tests pass',
  'Lint and typecheck are clean',
  'Code reviewed by a teammate',
  'Documentation updated',
  'No new warnings',
];

// Verification commands run in list order and stop at the first
// failure, so offer the cheap ones first.
const CHEAP_FIRST = [
  'lint',
  'typecheck',
  'check-types',
  'type-check',
  'test',
  'test:unit',
  'unit',
  'build',
];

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
  return syncTargets.map((target) => ({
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

function detectPackageManager(packageJson) {
  const field = packageJson.packageManager || '';
  if (field) {
    return field.split('@')[0];
  }
  if (fs.existsSync(path.join(projectRoot, 'pnpm-lock.yaml'))) {
    return 'pnpm';
  }
  if (fs.existsSync(path.join(projectRoot, 'yarn.lock'))) {
    return 'yarn';
  }
  if (
    fs.existsSync(path.join(projectRoot, 'bun.lockb')) ||
    fs.existsSync(path.join(projectRoot, 'bun.lock'))
  ) {
    return 'bun';
  }
  return 'npm';
}

function scriptCommand(packageManager, name) {
  if (packageManager === 'pnpm') {
    return `pnpm ${name}`;
  }
  if (packageManager === 'yarn') {
    return `yarn ${name}`;
  }
  if (packageManager === 'bun') {
    return `bun run ${name}`;
  }
  return `npm run ${name}`;
}

function orderScripts(scripts) {
  const priority = (name) => {
    const index = CHEAP_FIRST.indexOf(name.toLowerCase());
    return index === -1 ? CHEAP_FIRST.length : index;
  };
  return [...scripts].sort((a, b) => priority(a) - priority(b));
}

function detectVerificationScripts() {
  let packageJson;
  try {
    packageJson = JSON.parse(
      fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'),
    );
  } catch {
    return null;
  }
  const scripts = Object.keys(packageJson.scripts || {});
  if (scripts.length === 0) {
    return null;
  }
  return {
    packageManager: detectPackageManager(packageJson),
    scripts: orderScripts(scripts),
  };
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
  const options = DEFINITION_OF_DONE_PRESETS.map((item) => ({
    value: item,
    label: item,
    checked: present.has(normalizeItem(item)),
  }));
  const selected = await ui.multiselect({
    message: 'Pick the common ones',
    options,
    hint: ui.hintKeys(),
  });
  if (selected === null) {
    return true;
  }

  const added = selected.filter((item) => !present.has(normalizeItem(item)));
  const custom = await runCustomItemLoop(ui, {
    message: 'Add a custom item',
    placeholder: 'e.g. Changelog entry written',
    isDuplicate: (item) =>
      present.has(normalizeItem(item)) ||
      added.some((other) => normalizeItem(other) === normalizeItem(item)),
  });
  if (custom === null) {
    return true;
  }
  added.push(...custom);

  return saveItems(ui, filePath, DEFINITION_OF_DONE, added, definitionOfDoneFormat);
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
  const added = [];

  const detected = detectVerificationScripts();
  if (detected) {
    ui.note(
      `Found ${detected.scripts.length} script(s) in package.json (${detected.packageManager}).`,
    );
    const options = detected.scripts.map((name) => {
      const command = scriptCommand(detected.packageManager, name);
      return {
        value: command,
        label: name,
        hint: command,
        checked: present.has(normalizeItem(command)),
      };
    });
    const selected = await ui.multiselect({
      message: 'Which ones verify your project?',
      options,
      hint: ui.hintKeys(),
    });
    if (selected === null) {
      return true;
    }
    added.push(...selected.filter((command) => !present.has(normalizeItem(command))));
  } else {
    ui.note('No package.json scripts found — add commands below.');
  }

  const custom = await runCustomItemLoop(ui, {
    message: 'Add a verification command',
    placeholder: 'e.g. npm run lint && npm test',
    isDuplicate: (item) =>
      present.has(normalizeItem(item)) ||
      added.some((other) => normalizeItem(other) === normalizeItem(item)),
  });
  if (custom === null) {
    return true;
  }
  added.push(...custom);

  return saveItems(ui, filePath, VERIFICATION_COMMANDS, added, verificationCommandsFormat);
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
