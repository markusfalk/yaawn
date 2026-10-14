#!/usr/bin/env node
"use strict";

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
 *    Language-tagged instruction files — `yaawn-*.<lang>.instructions.md`
 *    inside the sync target's `languageInstructions` directory — are
 *    excluded from this sync and installed after the setup, once the
 *    selected languages are known.
 *    In a terminal this step is shown as the sleeping-dog animation from the
 *    yaawn landing page, with colored output — the terminal next to the dog
 *    explains the setup wizard that follows instead of listing sync steps.
 * 2. Runs a short three-step interactive setup wizard (skipped without a
 *    terminal or with --yes). Tab / shift+tab switch steps, esc finishes
 *    and writes all items at once, ctrl+c cancels without writing:
 *    - asks for your team's definition-of-done tasks and adds them as a
 *      checklist to `.yaawn/yaawn-definition-of-done.md`;
 *    - asks for the commands that verify your project and adds them in
 *      run order to `.yaawn/yaawn-verification-commands.md`.
 *      `/yaawn-verify-executed-plan` runs exactly these commands;
 *    - asks which languages the project uses (checkboxes) and installs
 *      only the matching language-tagged instructions. Untagged
 *      instructions always install. When the wizard is skipped, every
 *      language-tagged instruction installs.
 *
 * The task list lives in `install-tasks.json` next to this script:
 * which payload directories to sync, which files are seed-only, which
 * entries to delete first, and which directory holds the language-tagged
 * instruction files.
 * Edit the JSON to change what the install does — the logic in this
 * file stays untouched.
 */

const fs = require("fs");
const path = require("path");
const { createUi } = require("./ui");

const packageDir = path.join(__dirname, "..");
const projectRoot = process.env.INIT_CWD || process.cwd();
const pkg = require("../package.json");

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

const DEFINITION_OF_DONE = "yaawn-definition-of-done.md";
const VERIFICATION_COMMANDS = "yaawn-verification-commands.md";

// The delete step may only ever remove entries whose name starts with
// this prefix — the package's own namespace. Everything else in a
// synced folder stays untouched.
const OWNED_PREFIX = "yaawn-";

// Files the setup wizard writes to and you edit afterwards. They carry
// the yaawn- prefix but belong to you, so the delete step never removes
// them, even when a removeFirst pattern matches them.
const USER_OWNED_FILES = [DEFINITION_OF_DONE, VERIFICATION_COMMANDS];

// Plain text lines shown inside the terminal next to the sleeping dog
// while the sync runs: what the setup wizard that follows asks for,
// and why the skills need the answers. Kept free of the wizard's own
// placeholder examples — those show inside the wizard itself.
const SETUP_EXPLANATION = ["Almost ready,", "just a few more steps to set up."];

// An instruction file can carry a language tag:
// `yaawn-<name>.<lang>.instructions.md`. The tag is the segment between
// the name and the `.instructions.md` suffix, lowercase alphanumerics
// only. Files without a tag are language-agnostic and always install;
// tagged files install only when the user selects their language.
// Untagged files never match — `yaawn-open-source-first.instructions.md`
// has only one segment before the suffix, so it stays untagged.
const LANGUAGE_FILE_PATTERN = /^yaawn-.+\.([a-z0-9]+)\.instructions\.md$/;

// Display labels for the tags the package is likely to ship. Unknown
// tags fall back to a capitalized tag.
const LANGUAGE_LABELS = {
  css: "CSS",
  html: "HTML",
  js: "JavaScript",
  javascript: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
};

function languageLabel(lang) {
  const known = LANGUAGE_LABELS[lang];
  if (known) {
    return known;
  }
  return lang.charAt(0).toUpperCase() + lang.slice(1);
}

// Loads install-tasks.json, the data that describes what the install
// does (see the header comment). Fails loudly on a missing or invalid
// file — a broken task list means a broken install.
function loadTasks() {
  const tasksPath = path.join(__dirname, "install-tasks.json");
  let tasks;
  try {
    tasks = JSON.parse(fs.readFileSync(tasksPath, "utf8"));
  } catch (err) {
    console.error(`[agent-skills] Could not load ${tasksPath}: ${err.message}`);
    process.exit(1);
  }

  const isStringArray = (value) =>
    Array.isArray(value) && value.every((item) => typeof item === "string");
  const problems = [];
  const targets = Array.isArray(tasks.syncTargets) ? tasks.syncTargets : [];
  if (targets.length === 0) {
    problems.push('"syncTargets" must be a non-empty array');
  }
  targets.forEach((target, index) => {
    const entry = target || {};
    if (typeof entry.source !== "string" || typeof entry.target !== "string") {
      problems.push(`syncTargets[${index}] needs "source" and "target"`);
    }
    if (entry.seedOnly !== undefined && !isStringArray(entry.seedOnly)) {
      problems.push(`syncTargets[${index}] "seedOnly" must be a string array`);
    }
    if (entry.removeFirst !== undefined && !isStringArray(entry.removeFirst)) {
      problems.push(
        `syncTargets[${index}] "removeFirst" must be a string array`,
      );
    } else {
      (entry.removeFirst || [])
        .filter((pattern) => !isRemovePattern(pattern))
        .forEach((pattern) =>
          problems.push(
            `syncTargets[${index}] "removeFirst" pattern "${pattern}" must look like "dir/yaawn-*" (relative, no "..", scoped to the "yaawn-" prefix)`,
          ),
        );
    }
    if (
      entry.languageInstructions !== undefined &&
      !isRelativeDir(entry.languageInstructions)
    ) {
      problems.push(
        `syncTargets[${index}] "languageInstructions" must be a relative directory name (e.g. "instructions")`,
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

  tasks.syncTargets = targets.map((target) => ({
    seedOnly: [],
    removeFirst: [],
    ...target,
  }));
  return tasks;
}

// A remove pattern is "<relative dir>/yaawn-*". The prefix is fixed to
// the package's own namespace, so a pattern can never match — and the
// delete step can never remove — entries the project owns, not even in
// a folder the project shares with other tools (e.g. .github/ or
// .agents/skills/).
function isRemovePattern(pattern) {
  const segments = pattern.split("/");
  const last = segments[segments.length - 1];
  const dirs = segments.slice(0, -1);
  return (
    !path.isAbsolute(pattern) &&
    dirs.every(
      (dir) => dir !== "" && dir !== "." && dir !== ".." && !dir.includes("*"),
    ) &&
    last === `${OWNED_PREFIX}*`
  );
}

// A relative directory name: a non-empty string, not absolute, with no
// empty, "." or ".." segments — the config may only point at a directory
// inside the payload, never outside it.
function isRelativeDir(value) {
  if (typeof value !== "string" || value === "") {
    return false;
  }
  if (path.isAbsolute(value)) {
    return false;
  }
  return value
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

const tasks = loadTasks();

function parseFlags(argv) {
  const flags = {
    help: false,
    version: false,
    yes: false,
    noColor: false,
    noMotion: false,
  };
  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") {
      flags.help = true;
    } else if (arg === "-v" || arg === "--version") {
      flags.version = true;
    } else if (arg === "-y" || arg === "--yes") {
      flags.yes = true;
    } else if (arg === "--no-color") {
      flags.noColor = true;
    } else if (arg === "--no-motion") {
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

After syncing, the setup wizard asks for your team's definition of
done, your verification commands, and — in a checkbox step — which
languages your project uses. Only the matching language-tagged
instructions (yaawn-*.<lang>.instructions.md) are installed. The
wizard is skipped with --yes or without a terminal — then all
language-tagged instructions install.

Keyboard controls in the definition-of-done / verification-commands steps:
  enter            add the typed item to the current step
  tab / shift+tab  switch to the next / previous step
  esc              finish the setup and save all items
  ctrl+c           cancel the install (nothing is written)

Keyboard controls in the language step (checkboxes):
  space            toggle the language under the cursor
  up / down        move the cursor
  enter            confirm the selection and continue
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

// Collects the language-tagged instruction files across all sync
// targets: files matching LANGUAGE_FILE_PATTERN directly inside a
// target's languageInstructions directory. Returns entries of
// { step, fileName, lang }.
function collectLanguageEntries(steps) {
  const entries = [];
  for (const step of steps) {
    if (!step.languageInstructions) {
      continue;
    }
    const dir = path.join(step.sourceDir, step.languageInstructions);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      continue;
    }
    for (const fileName of fs.readdirSync(dir)) {
      if (!fs.statSync(path.join(dir, fileName)).isFile()) {
        continue;
      }
      const match = fileName.match(LANGUAGE_FILE_PATTERN);
      if (match) {
        entries.push({ step, fileName, lang: match[1] });
      }
    }
  }
  return entries;
}

// Groups the tagged files by language and builds the multiselect
// options, sorted by language tag. A language is pre-checked when its
// files are already installed in the project, so re-running the
// install keeps the previous selection.
function buildLanguageOptions(entries) {
  const byLang = new Map();
  for (const entry of entries) {
    if (!byLang.has(entry.lang)) {
      byLang.set(entry.lang, []);
    }
    byLang.get(entry.lang).push(entry);
  }
  return [...byLang.entries()]
    .sort(([langA], [langB]) => langA.localeCompare(langB))
    .map(([lang, langEntries]) => ({
      value: lang,
      label: languageLabel(lang),
      checked: langEntries.some((entry) =>
        fs.existsSync(
          path.join(
            entry.step.targetDir,
            entry.step.languageInstructions,
            entry.fileName,
          ),
        ),
      ),
    }));
}

// Returns the language tag when src is a language-tagged instruction
// file of this step — a tagged file directly inside the step's
// languageInstructions directory — and null for every other file, so
// the sync filter only ever applies to tagged instruction files.
function languageTagOf(step, src) {
  if (!step.languageInstructions) {
    return null;
  }
  if (
    path.dirname(src) !== path.join(step.sourceDir, step.languageInstructions)
  ) {
    return null;
  }
  const match = path.basename(src).match(LANGUAGE_FILE_PATTERN);
  return match ? match[1] : null;
}

// Reports which language-tagged instructions the sync installed.
function reportLanguages(ui, entries, selectedLanguages) {
  if (entries.length === 0) {
    return;
  }
  if (selectedLanguages.length === 0) {
    ui.log.step("No language-specific instructions installed.");
    return;
  }
  ui.log.step(
    `Installed language-specific instructions: ${selectedLanguages.map(languageLabel).join(", ")}`,
  );
}

// Copies the language-tagged instruction files selected in the setup
// from the package into the project, then reports what was installed.
// The main sync excluded these files, so this runs after the wizard.
function installLanguageInstructions(ui, entries, selectedLanguages) {
  try {
    for (const entry of entries) {
      if (!selectedLanguages.includes(entry.lang)) {
        continue;
      }
      const targetPath = path.join(
        entry.step.targetDir,
        entry.step.languageInstructions,
        entry.fileName,
      );
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.copyFileSync(
        path.join(
          entry.step.sourceDir,
          entry.step.languageInstructions,
          entry.fileName,
        ),
        targetPath,
      );
    }
  } catch (err) {
    ui.log.error(
      `Failed to install language-specific instructions: ${err.message}`,
    );
    return;
  }
  reportLanguages(ui, entries, selectedLanguages);
}

function syncPayload(steps, selectedLanguages) {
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
        filter: (src, dest) => {
          if (
            step.seedOnly.includes(path.basename(src)) &&
            fs.existsSync(dest)
          ) {
            return false;
          }
          const lang = languageTagOf(step, src);
          if (lang && !selectedLanguages.includes(lang)) {
            return false;
          }
          return true;
        },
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
    const replaced =
      step.removed > 0 ? ` (replaced ${step.removed} yaawn entries)` : "";
    ui.log.success(`Synced ${step.source}/ to ${step.targetDir}${replaced}`);
  }
}

const definitionOfDoneFormat = {
  parse: (line) =>
    line.startsWith("- [ ] ") ? line.slice("- [ ] ".length) : null,
  format: (item) => `- [ ] ${item}`,
};

// Commands are wrapped in backticks unless they contain one themselves.
const verificationCommandsFormat = {
  parse: (line) => {
    if (!line.startsWith("- ")) {
      return null;
    }
    const item = line.slice("- ".length).trim();
    const wrapped = item.match(/^`([^`]+)`$/);
    return wrapped ? wrapped[1] : item || null;
  },
  format: (command) =>
    command.includes("`") ? `- ${command}` : `- \`${command}\``,
};

function readListItems(filePath, { parse }) {
  return fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .map(parse)
    .filter((item) => item !== null);
}

function appendListItems(filePath, items, { format }) {
  let content = fs.readFileSync(filePath, "utf8");
  if (!content.endsWith("\n")) {
    content += "\n";
  }
  content += items.map(format).join("\n") + "\n";
  fs.writeFileSync(filePath, content);
}

function normalizeItem(item) {
  return item.replace(/`/g, "").trim().toLowerCase();
}

function appendItemsToFile(ui, step) {
  if (step.collected.length === 0) {
    ui.log.step(`No changes to .yaawn/${step.fileName}.`);
    return;
  }
  appendListItems(step.filePath, step.collected, step.listFormat);
  ui.log.success(
    `Added ${step.collected.length} item(s) to .yaawn/${step.fileName}`,
  );
}

const WIZARD_STEP_DEFINITIONS = [
  {
    label: "Definition of Done",
    fileName: DEFINITION_OF_DONE,
    listFormat: definitionOfDoneFormat,
    intro: [
      "Tasks your team requires before work counts as done.",
      `They live in .yaawn/${DEFINITION_OF_DONE} and survive updates.`,
    ],
    currentItemsLabel: "Current items:",
    emptyNote: "No items yet.",
    message: "Enter a task",
    placeholder: "Changelog entry written",
  },
  {
    label: "Verification Commands",
    fileName: VERIFICATION_COMMANDS,
    listFormat: verificationCommandsFormat,
    intro: [
      "Commands /yaawn-verify-executed-plan runs in this order, stopping at the first failure.",
      "Put the cheap ones first (lint, typecheck, tests) and e2e last.",
      `They live in .yaawn/${VERIFICATION_COMMANDS}.`,
    ],
    currentItemsLabel: "Current commands:",
    emptyNote: null,
    message: "Enter a verification command",
    placeholder: "npm run lint && npm test",
  },
  {
    type: "multiselect",
    label: "Languages",
    message: "Select languages",
    intro: [
      "Check the languages your project uses —",
      "only the matching instructions are installed.",
    ],
  },
];

// Reads each step's existing items up front. Steps whose file is
// missing are skipped with a warning, as before. The language step is
// a checkbox list without a file; it is left out when the package
// ships no language-tagged instructions.
function loadWizardSteps(ui, languageOptions) {
  const steps = [];
  for (const definition of WIZARD_STEP_DEFINITIONS) {
    if (definition.type === "multiselect") {
      if (languageOptions.length > 0) {
        steps.push({
          ...definition,
          options: languageOptions,
          existingItems: [],
          collected: [],
        });
      }
      continue;
    }
    const filePath = path.join(projectRoot, ".yaawn", definition.fileName);
    if (!fs.existsSync(filePath)) {
      ui.log.warn(
        `.yaawn/${definition.fileName} not found, skipping setup: ${filePath}`,
      );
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

const BRAND_HEX = "#0096ff";

// Builds the framed wizard view: a bordered card around the step
// indicator, section content and item lists, with an inverted footer
// showing the keyboard shortcuts. Returns header lines (above the
// prompt), footer lines (below it), and a wrapLine function that pads
// prompt lines to the frame width. A checkbox step renders its option
// rows between the header and the footer, so the frame width accounts
// for them.
function buildFrame(ui, steps, activeIndex, warning) {
  const { frame } = ui.s;
  const pad = "  ";
  const border = (text) => ui.c.hex(BRAND_HEX, text);

  const step = steps[activeIndex];
  const indicator = ui.renderSteps({
    steps: steps.map(({ label, collected }) => ({
      label,
      count: collected.length,
    })),
    activeIndex,
  });

  // Collect content lines (without frame wrapping) to measure width.
  const contentLines = [];
  for (const line of indicator) {
    contentLines.push(`  ${line}`);
  }
  contentLines.push("");
  contentLines.push(
    `${ui.c.hex(BRAND_HEX, ui.s.diamond)} ${ui.c.bold(step.label)}`,
  );
  for (const text of step.intro) {
    contentLines.push(`${ui.c.gray(ui.s.bar)} ${ui.c.dim(text)}`);
  }
  if (step.existingItems.length > 0) {
    contentLines.push(
      `${ui.c.gray(ui.s.bar)} ${ui.c.dim(step.currentItemsLabel)}`,
    );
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

  // Frame width: fit content, footer hints, the prompt rows of a
  // checkbox step, and a reasonable minimum.
  const hints = ui.hintKeys(step.type);
  const footerText = ` ${hints} `;
  const promptWidths = [];
  if (step.type === "multiselect") {
    promptWidths.push(ui.visibleLength(`${ui.s.pointer} ${step.message}`));
    for (const option of step.options) {
      promptWidths.push(
        ui.visibleLength(`  ${ui.s.pointer} ${ui.s.boxOn} ${option.label}`),
      );
    }
  }
  const maxContentWidth = Math.max(
    ...contentLines.map((line) => ui.visibleLength(line)),
    ...promptWidths,
    ui.visibleLength(footerText) - pad.length * 2,
    40,
  );
  const frameInnerWidth = maxContentWidth;

  const wrapLine = (line) => {
    const visible = ui.visibleLength(line);
    const rightPad = " ".repeat(Math.max(0, frameInnerWidth - visible));
    return `${border(frame.vertical)}${pad}${line}${rightPad}${pad}${border(frame.vertical)}`;
  };

  const emptyLine = wrapLine("");
  const horizontal = frame.horizontal.repeat(frameInnerWidth + pad.length * 2);
  const topBorder = border(`${frame.topLeft}${horizontal}${frame.topRight}`);
  const frameSeparator = border(
    `${frame.topLeft}${horizontal}${frame.topRight}`,
  );
  const bottomBorder = border(
    `${frame.bottomLeft}${horizontal}${frame.bottomRight}`,
  );

  const header = [topBorder, emptyLine];
  for (const line of contentLines) {
    header.push(wrapLine(line));
  }
  header.push(emptyLine);

  const footerVisible = ui.visibleLength(footerText);
  const footerPad = " ".repeat(
    Math.max(0, frameInnerWidth + pad.length * 2 - footerVisible),
  );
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

// Three-step wizard inside a bordered frame. All steps share one
// redraw, so the frame is painted once and repainted in place — tab /
// shift+tab switch steps (wrapping around) without the window ever
// accumulating. Enter adds an item to the active step; on the checkbox
// step it confirms the selection and continues. Esc finishes. Items
// stay in memory until esc so that ctrl+c (which exits inside the
// prompt) leaves every file untouched. The footer shows the keyboard
// shortcuts in inverted colors.
async function runSetupWizard(ui, steps) {
  let activeIndex = 0;
  let warning = null;
  const redraw = ui.createRedraw();
  while (true) {
    const step = steps[activeIndex];
    const { header, footer, wrapLine } = buildFrame(
      ui,
      steps,
      activeIndex,
      warning,
    );
    warning = null;

    const result =
      step.type === "multiselect"
        ? await ui.multiselect({
            message: step.message,
            options: step.options,
            header,
            footer,
            wrapLine,
            redraw,
          })
        : await ui.text({
            message: step.message,
            placeholder: step.placeholder,
            header,
            footer,
            wrapLine,
            redraw,
          });

    if (result.action === "finish") {
      return;
    }
    if (result.action === "navigate") {
      const offset = result.direction === "next" ? 1 : -1;
      activeIndex = wrapStepIndex(activeIndex + offset, steps.length);
    } else if (step.type === "multiselect") {
      // enter confirms the selection and moves on to the next step
      activeIndex = wrapStepIndex(activeIndex + 1, steps.length);
    } else {
      warning = collectItem(step, result.value);
    }
  }
}

// Runs the setup wizard and writes the collected items. Returns the
// selected language tags from the checkbox step, or null when the
// wizard did not run or has no language step.
async function runInteractiveSetup(ui, languageOptions) {
  const steps = loadWizardSteps(ui, languageOptions);
  if (steps.length === 0) {
    return null;
  }
  await runSetupWizard(ui, steps);
  ui.line();
  steps.forEach((step) => {
    if (step.type !== "multiselect") {
      appendItemsToFile(ui, step);
    }
  });
  const languageStep = steps.find((step) => step.type === "multiselect");
  if (!languageStep) {
    return null;
  }
  return languageStep.options
    .filter((option) => option.checked)
    .map((option) => option.value);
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
    const languageEntries = collectLanguageEntries(steps);
    const allLanguages = [
      ...new Set(languageEntries.map((entry) => entry.lang)),
    ].sort();
    // Pre-check the languages already installed in the project. Must
    // happen before the sync, which removes them again.
    const languageOptions =
      interactive && !flags.yes ? buildLanguageOptions(languageEntries) : [];
    if (interactive) {
      ui.intro(pkg.version);
      const animator = ui.createSyncAnimator(steps, SETUP_EXPLANATION);
      // Language-tagged instruction files are excluded from the sync
      // and installed after the setup, once the languages are known.
      syncPayload(steps, []);
      await animator.finish();
      for (const step of steps) {
        reportStep(ui, step, false);
      }
      const selection = flags.yes
        ? null
        : await runInteractiveSetup(ui, languageOptions);
      const selectedLanguages = selection === null ? allLanguages : selection;
      installLanguageInstructions(ui, languageEntries, selectedLanguages);
      if (flags.yes) {
        ui.log.step("Skipping the interactive setup (--yes).");
      }
      ui.outro();
    } else {
      syncPayload(steps, allLanguages);
      for (const step of steps) {
        reportStep(ui, step, true);
      }
      reportLanguages(ui, languageEntries, allLanguages);
      ui.log.step("Skipping the interactive setup (no terminal).");
      ui.log.step(
        `Your definition of done stays as-is: .yaawn/${DEFINITION_OF_DONE}`,
      );
      ui.log.step(
        `Your verification commands stay as-is: .yaawn/${VERIFICATION_COMMANDS}`,
      );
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
    console.error("[agent-skills] Install failed:", err.message);
    if (interactive) {
      process.exit(0);
    }
  });
