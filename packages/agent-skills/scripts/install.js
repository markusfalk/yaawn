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
 *    First, the yaawn-owned entries an earlier install wrote are deleted
 *    (the `removeFirst` patterns, e.g. `.agents/skills/yaawn-*`), so files
 *    the package no longer ships disappear. The delete step only ever
 *    removes entries scoped to the `yaawn-` prefix and never removes
 *    `.yaawn/yaawn-definition-of-done.md` or
 *    `.yaawn/yaawn-verification-commands.md` — the files you edit.
 *    Everything else in those folders — your own skills, workflows, and
 *    templates — is left alone.
 *    Everything is overwritten — the package is the source of truth — except
 *    `.yaawn/yaawn-definition-of-done.md` and `.yaawn/yaawn-verification-commands.md`,
 *    which are only seeded when missing so your team's answers survive updates.
 *    `.yaawn/` is meant to be committed — the install script never touches
 *    `.gitignore`.
 *    In a terminal this step is shown as the sleeping-dog animation from the
 *    yaawn landing page, with colored output — the terminal next to the dog
 *    explains the setup wizard that follows instead of listing sync steps.
 * 2. Runs a short two-step interactive setup wizard (skipped without a
 *    terminal or with --yes). Tab / shift+tab switch steps, esc finishes
 *    and writes all items at once, ctrl+c cancels without writing:
 *    - asks for your team's definition-of-done tasks and adds them as a
 *      checklist to `.yaawn/yaawn-definition-of-done.md`;
 *    - asks for the commands that verify your project and adds them in
 *      run order to `.yaawn/yaawn-verification-commands.md`.
 *      `/yaawn-verify-executed-plan` runs exactly these commands.
 *
 * The task list lives in `install-tasks.json` next to this script:
 * which payload directories to sync, which files are seed-only, and which
 * entries to delete first.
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

// The delete step may only ever remove entries whose name starts with
// this prefix — the package's own namespace. Everything else in a
// synced folder stays untouched.
const OWNED_PREFIX = 'yaawn-';

// Files the setup wizard writes to and you edit afterwards. They carry
// the yaawn- prefix but belong to you, so the delete step never removes
// them, even when a removeFirst pattern matches them.
const USER_OWNED_FILES = [DEFINITION_OF_DONE, VERIFICATION_COMMANDS];

// Plain text lines shown inside the terminal next to the sleeping dog
// while the sync runs: what the setup wizard that follows asks for,
// and why the skills need the answers. Kept free of the wizard's own
// placeholder examples — those show inside the wizard itself.
const SETUP_EXPLANATION = [
  'A short setup follows.',
  "It asks for your team's",
  'definition of done and',
  'the commands to verify',
  'a plan.',
  '',
  "yaawn's skills use both",
  'to check finished work.',
];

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
    if (entry.removeFirst !== undefined && !isStringArray(entry.removeFirst)) {
      problems.push(`syncTargets[${index}] "removeFirst" must be a string array`);
    } else {
      (entry.removeFirst || [])
        .filter((pattern) => !isRemovePattern(pattern))
        .forEach((pattern) =>
          problems.push(
            `syncTargets[${index}] "removeFirst" pattern "${pattern}" must look like "dir/yaawn-*" (relative, no "..", scoped to the "yaawn-" prefix)`,
          ),
        );
    }
  });
  if (problems.length > 0) {
    console.error(`[agent-skills] Invalid ${tasksPath}:`);
    for (const problem of problems) {
      console.error(`[agent-skills] - ${problem}`);
    }
    process.exit(1);
  }

  tasks.syncTargets = targets.map((target) => ({ seedOnly: [], removeFirst: [], ...target }));
  return tasks;
}

// A remove pattern is "<relative dir>/yaawn-*". The prefix is fixed to
// the package's own namespace, so a pattern can never match — and the
// delete step can never remove — entries the project owns, not even in
// a folder the project shares with other tools (e.g. .github/ or
// .agents/skills/).
function isRemovePattern(pattern) {
  const segments = pattern.split('/');
  const last = segments[segments.length - 1];
  const dirs = segments.slice(0, -1);
  return (
    !path.isAbsolute(pattern) &&
    dirs.every((dir) => dir !== '' && dir !== '.' && dir !== '..' && !dir.includes('*')) &&
    last === `${OWNED_PREFIX}*`
  );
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
  enter            add the typed item to the current step
  tab / shift+tab  switch to the next / previous step
  esc              finish the setup and save all items
  ctrl+c           cancel the install (nothing is written)`);
}

function buildSteps() {
  return tasks.syncTargets.map((target) => ({
    ...target,
    label: `sync ${target.target}`,
    sourceDir: path.join(packageDir, target.source),
    targetDir: path.join(projectRoot, target.target),
    ok: null,
    skipped: false,
    removed: 0,
    error: null,
  }));
}

// Deletes the entries an earlier install wrote, so files the package no
// longer ships (e.g. a removed skill) disappear. The delete is scoped:
// only entries whose name starts with the yaawn- prefix are removed,
// and user-owned files — seed-only files plus the ones the setup wizard
// writes and you edit afterwards — are never deleted, even when a
// pattern matches them. A symlink is removed itself, never followed.
function removeOwnedEntries(step) {
  let removed = 0;
  for (const pattern of step.removeFirst) {
    const dir = path.join(step.targetDir, path.dirname(pattern));
    const prefix = path.basename(pattern).slice(0, -1);
    if (prefix !== OWNED_PREFIX) {
      continue;
    }
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      continue;
    }
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith(OWNED_PREFIX)) {
        continue;
      }
      if (step.seedOnly.includes(name) || USER_OWNED_FILES.includes(name)) {
        continue;
      }
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

function syncPayload(steps) {
  for (const step of steps) {
    if (!fs.existsSync(step.sourceDir)) {
      step.skipped = true;
      step.ok = true;
      continue;
    }

    try {
      step.removed = removeOwnedEntries(step);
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
    const replaced = step.removed > 0 ? ` (replaced ${step.removed} yaawn entries)` : '';
    ui.log.success(`Synced ${step.source}/ to ${step.targetDir}${replaced}`);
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

function appendItemsToFile(ui, step) {
  if (step.collected.length === 0) {
    ui.log.step(`No changes to .yaawn/${step.fileName}.`);
    return;
  }
  appendListItems(step.filePath, step.collected, step.listFormat);
  ui.log.success(`Added ${step.collected.length} item(s) to .yaawn/${step.fileName}`);
}

const WIZARD_STEP_DEFINITIONS = [
  {
    label: 'Definition of Done',
    fileName: DEFINITION_OF_DONE,
    listFormat: definitionOfDoneFormat,
    intro: [
      'Tasks your team requires before work counts as done.',
      `They live in .yaawn/${DEFINITION_OF_DONE} and survive updates.`,
    ],
    currentItemsLabel: 'Current items:',
    emptyNote: 'No items yet.',
    message: 'Enter a task',
    placeholder: 'Changelog entry written',
  },
  {
    label: 'Verification Commands',
    fileName: VERIFICATION_COMMANDS,
    listFormat: verificationCommandsFormat,
    intro: [
      'Commands /yaawn-verify-executed-plan runs in this order, stopping at the first failure.',
      'Put the cheap ones first (lint, typecheck, tests) and e2e last.',
      `They live in .yaawn/${VERIFICATION_COMMANDS}.`,
    ],
    currentItemsLabel: 'Current commands:',
    emptyNote: null,
    message: 'Enter a verification command',
    placeholder: 'npm run lint && npm test',
  },
];

// Reads each step's existing items up front. Steps whose file is
// missing are skipped with a warning, as before.
function loadWizardSteps(ui) {
  const steps = [];
  for (const definition of WIZARD_STEP_DEFINITIONS) {
    const filePath = path.join(projectRoot, '.yaawn', definition.fileName);
    if (!fs.existsSync(filePath)) {
      ui.log.warn(`.yaawn/${definition.fileName} not found, skipping setup: ${filePath}`);
      continue;
    }
    steps.push({
      ...definition,
      filePath,
      existingItems: readListItems(filePath, definition.listFormat),
      collected: [],
    });
  }
  return steps;
}

function isDuplicateItem(step, item) {
  const normalized = normalizeItem(item);
  return [...step.existingItems, ...step.collected].some(
    (known) => normalizeItem(known) === normalized,
  );
}

function wrapStepIndex(index, stepCount) {
  return (index + stepCount) % stepCount;
}

const BRAND_HEX = '#0096ff';

// Builds the framed wizard view: a bordered card around the step
// indicator, section content and item lists, with an inverted footer
// showing the keyboard shortcuts. Returns header lines (above the
// text input), footer lines (below it), and a wrapLine function that
// pads input lines to the frame width.
function buildFrame(ui, steps, activeIndex, warning) {
  const { frame } = ui.s;
  const pad = '  ';
  const border = (text) => ui.c.hex(BRAND_HEX, text);

  const step = steps[activeIndex];
  const indicator = ui.renderSteps({
    steps: steps.map(({ label, collected }) => ({ label, count: collected.length })),
    activeIndex,
  });

  // Collect content lines (without frame wrapping) to measure width.
  const contentLines = [];
  for (const line of indicator) {
    contentLines.push(`  ${line}`);
  }
  contentLines.push('');
  contentLines.push(`${ui.c.hex(BRAND_HEX, ui.s.diamond)} ${ui.c.bold(step.label)}`);
  for (const text of step.intro) {
    contentLines.push(`${ui.c.gray(ui.s.bar)} ${ui.c.dim(text)}`);
  }
  if (step.existingItems.length > 0) {
    contentLines.push(`${ui.c.gray(ui.s.bar)} ${ui.c.dim(step.currentItemsLabel)}`);
    for (const item of step.existingItems) {
      contentLines.push(`${ui.c.gray(ui.s.bar)} ${ui.c.dim(`- ${item}`)}`);
    }
  } else if (step.emptyNote) {
    contentLines.push(`${ui.c.gray(ui.s.bar)} ${ui.c.dim(step.emptyNote)}`);
  }
  for (const item of step.collected) {
    contentLines.push(`${ui.c.green(ui.s.tick)} ${item}`);
  }
  if (warning) {
    contentLines.push(ui.c.yellow(`${ui.s.warn} ${warning}`));
  }

  // Frame width: fit content, footer hints, and a reasonable minimum.
  const hints = ui.hintKeys();
  const footerText = ` ${hints} `;
  const maxContentWidth = Math.max(
    ...contentLines.map((line) => ui.visibleLength(line)),
    ui.visibleLength(footerText) - pad.length * 2,
    40,
  );
  const frameInnerWidth = maxContentWidth;

  const wrapLine = (line) => {
    const visible = ui.visibleLength(line);
    const rightPad = ' '.repeat(Math.max(0, frameInnerWidth - visible));
    return `${border(frame.vertical)}${pad}${line}${rightPad}${pad}${border(frame.vertical)}`;
  };

  const emptyLine = wrapLine('');
  const horizontal = frame.horizontal.repeat(frameInnerWidth + pad.length * 2);
  const topBorder = border(`${frame.topLeft}${horizontal}${frame.topRight}`);
  const frameSeparator = border(`${frame.topLeft}${horizontal}${frame.topRight}`);
  const bottomBorder = border(`${frame.bottomLeft}${horizontal}${frame.bottomRight}`);

  const header = [topBorder, emptyLine];
  for (const line of contentLines) {
    header.push(wrapLine(line));
  }
  header.push(emptyLine);

  const footerVisible = ui.visibleLength(footerText);
  const footerPad = ' '.repeat(Math.max(0, frameInnerWidth + pad.length * 2 - footerVisible));
  const footerLine = `${border(frame.vertical)}${ui.bgHex(BRAND_HEX, footerText)}${ui.bgHex(BRAND_HEX, footerPad)}${border(frame.vertical)}`;
  const footer = [emptyLine, frameSeparator, footerLine, bottomBorder];

  return { header, footer, wrapLine };
}

function collectItem(step, item) {
  if (isDuplicateItem(step, item)) {
    return `Already listed: ${item}`;
  }
  step.collected.push(item);
  return null;
}

// Two-step wizard inside a bordered frame. All steps share one redraw,
// so the frame is painted once and repainted in place — tab / shift+tab
// switch steps (wrapping around) without the window ever accumulating.
// Enter adds an item to the active step. Esc finishes. Items stay in
// memory until esc so that ctrl+c (which exits inside the prompt)
// leaves every file untouched. The footer shows the keyboard shortcuts
// in inverted colors.
async function runSetupWizard(ui, steps) {
  let activeIndex = 0;
  let warning = null;
  const redraw = ui.createRedraw();
  while (true) {
    const step = steps[activeIndex];
    const { header, footer, wrapLine } = buildFrame(ui, steps, activeIndex, warning);
    warning = null;

    const result = await ui.text({
      message: step.message,
      placeholder: step.placeholder,
      header,
      footer,
      wrapLine,
      redraw,
    });

    if (result.action === 'finish') {
      return;
    }
    if (result.action === 'navigate') {
      const offset = result.direction === 'next' ? 1 : -1;
      activeIndex = wrapStepIndex(activeIndex + offset, steps.length);
    } else {
      warning = collectItem(step, result.value);
    }
  }
}

async function runInteractiveSetup(ui) {
  const steps = loadWizardSteps(ui);
  if (steps.length === 0) {
    return;
  }
  await runSetupWizard(ui, steps);
  ui.line();
  steps.forEach((step) => appendItemsToFile(ui, step));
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
      const animator = ui.createSyncAnimator(steps, SETUP_EXPLANATION);
      syncPayload(steps);
      await animator.finish();
      for (const step of steps) {
        reportStep(ui, step, false);
      }
      if (flags.yes) {
        ui.log.step('Skipping the interactive setup (--yes).');
      } else {
        await runInteractiveSetup(ui);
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
