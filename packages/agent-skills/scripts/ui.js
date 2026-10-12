'use strict';

/**
 * Terminal UI kit for the @yaawn/agent-skills installer.
 *
 * Zero dependencies on purpose: the installer runs via
 * `npx @yaawn/agent-skills`, so every dependency would tax the first
 * run for every consumer. Everything here is built on ANSI escape
 * codes and readline keypress events.
 *
 * The sleeping-dog animation is a terminal port of the hero animation
 * on the yaawn landing page (index.html) — same layout, same blue
 * palette from styles.css.
 */

const readline = require('node:readline');

// Palette mirrored from styles.css (landing page hero animation).
const BRAND = '#0096ff';
const BLUE_300 = '#8fd6ff';
const BLUE_400 = '#4fb8ff';
const BLUE_800 = '#003e8f';
const DOT_RED = '#ff5f57';
const DOT_YELLOW = '#febc2e';
const DOT_GREEN = '#28c840';

// Sleeping dog + terminal frame, ported from index.html.
const DOG_LINES = ['      __', "(___()'`;", '/,    /`', '\\\\"--\\\\'];
const DOG_OFFSET = 12;
const SCREEN_INNER = 25;
// Which Z's float above the dog at each step of the sleep cycle.
const Z_PATTERN = [
  [],
  [],
  [],
  [0],
  [0, 1],
  [0, 1],
  [0, 1, 2],
  [0, 1, 2],
  [0, 1, 2],
  [0, 1, 2],
  [1, 2],
  [2],
];
const TICK_MS = 130;
const MAX_VISIBLE_OPTIONS = 10;

function detectColorSupport() {
  const env = process.env;
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') {
    return false;
  }
  if (
    env.FORCE_COLOR !== undefined &&
    env.FORCE_COLOR !== '' &&
    env.FORCE_COLOR !== '0'
  ) {
    return true;
  }
  if (!process.stdout.isTTY) {
    return false;
  }
  if (env.TERM === 'dumb') {
    return false;
  }
  if (process.platform === 'win32') {
    // Legacy cmd.exe has no ANSI support; Windows Terminal, VS Code
    // and friends do.
    return Boolean(
      env.WT_SESSION ||
        env.ANSICON ||
        env.ConEmuANSI === 'ON' ||
        (env.TERM_PROGRAM || '').toLowerCase() === 'vscode',
    );
  }
  return true;
}

function detectUnicodeSupport() {
  if (process.platform !== 'win32') {
    return process.env.TERM !== 'linux';
  }
  const env = process.env;
  return Boolean(
    env.WT_SESSION ||
      env.ANSICON ||
      env.ConEmuANSI === 'ON' ||
      (env.TERM_PROGRAM || '').toLowerCase() === 'vscode',
  );
}

function parseHex(hex) {
  const value = parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function createUi({ color = true, motion = true, interactive = false } = {}) {
  const useColor = color && detectColorSupport();
  const unicode = detectUnicodeSupport();
  const separator = unicode ? ' · ' : ' | ';

  const write = (text) => process.stdout.write(text);
  const line = (text = '') => write(`${text}\n`);

  const paint = (open, close) => (text) =>
    useColor ? `\x1b[${open}m${text}\x1b[${close}m` : String(text);

  const hex = (hexColor, text) => {
    if (!useColor) {
      return String(text);
    }
    const [r, g, b] = parseHex(hexColor);
    return `\x1b[38;2;${r};${g};${b}m${text}\x1b[39m`;
  };

  // Paints each character with a color interpolated across `stops`.
  const gradient = (text, stops) => {
    text = String(text);
    if (!useColor || text.length === 0) {
      return text;
    }
    const rgbs = stops.map(parseHex);
    const parts = [];
    for (let i = 0; i < text.length; i++) {
      const t = text.length === 1 ? 0 : i / (text.length - 1);
      const segment = Math.min(
        Math.floor(t * (rgbs.length - 1)),
        rgbs.length - 2,
      );
      const local = t * (rgbs.length - 1) - segment;
      const [r1, g1, b1] = rgbs[segment];
      const [r2, g2, b2] = rgbs[segment + 1];
      const r = Math.round(r1 + (r2 - r1) * local);
      const g = Math.round(g1 + (g2 - g1) * local);
      const b = Math.round(b1 + (b2 - b1) * local);
      parts.push(`\x1b[38;2;${r};${g};${b}m${text[i]}`);
    }
    return `${parts.join('')}\x1b[39m`;
  };

  const c = {
    bold: paint('1', '22'),
    dim: paint('2', '22'),
    inverse: paint('7', '27'),
    red: paint('31', '39'),
    green: paint('32', '39'),
    yellow: paint('33', '39'),
    cyan: paint('36', '39'),
    gray: paint('90', '39'),
    brightWhite: paint('97', '39'),
    hex,
  };

  const s = {
    tick: unicode ? '✔' : '√',
    cross: unicode ? '✖' : '×',
    warn: unicode ? '▲' : '!',
    pointer: unicode ? '❯' : '>',
    diamond: unicode ? '◆' : '*',
    bar: unicode ? '│' : '|',
    boxOn: unicode ? '◼' : '[x]',
    boxOff: unicode ? '◻' : '[ ]',
    ellipsis: unicode ? '…' : '...',
  };

  // In non-interactive mode (CI, pipes) keep the plain, greppable
  // `[agent-skills] ...` output the installer has always printed.
  const log = {
    step: (msg) =>
      interactive
        ? line(`${c.gray(s.bar)} ${msg}`)
        : console.log(`[agent-skills] ${msg}`),
    success: (msg) =>
      interactive
        ? line(`${c.green(s.tick)} ${msg}`)
        : console.log(`[agent-skills] ${msg}`),
    warn: (msg) =>
      interactive
        ? line(`${c.yellow(s.warn)} ${msg}`)
        : console.warn(`[agent-skills] ${msg}`),
    error: (msg) =>
      interactive
        ? line(`${c.red(s.cross)} ${msg}`)
        : console.error(`[agent-skills] ${msg}`),
  };

  const section = (title) => {
    line();
    line(`${hex(BRAND, s.diamond)} ${c.bold(title)}`);
  };

  const note = (text) => line(`${c.gray(s.bar)} ${c.dim(text)}`);

  const hintKeys = () =>
    [
      unicode ? '↑/↓ move' : 'arrow keys move',
      'space toggles',
      'enter confirms',
      'a toggles all',
      'i inverts',
      'esc skips setup',
    ].join(separator);

  // Redraws a block of lines in place. Tracks how many lines were
  // written so the next draw erases exactly that many.
  const createRedraw = () => {
    let rendered = 0;
    return (lines) => {
      if (rendered > 0) {
        write(`\x1b[${rendered}A`);
      }
      write(lines.map((text) => `\x1b[2K${text}\n`).join(''));
      if (rendered > lines.length) {
        write(`\x1b[${rendered - lines.length}A`);
      }
      rendered = lines.length;
    };
  };

  // --- Sleeping-dog animation (ported from the landing page) ---

  const renderDogFrame = ({ tasks, title, zIndexes, cursorOn }) => {
    const dogStart = 4 + tasks.length;
    const zSlots = [
      { col: 3, row: dogStart - 1, char: 'z' },
      { col: 6, row: dogStart - 2, char: 'z' },
      { col: 9, row: dogStart - 3, char: 'Z' },
    ];
    const zByRow = new Map();
    for (const index of zIndexes) {
      const slot = zSlots[index];
      if (slot) {
        zByRow.set(slot.row, slot);
      }
    }
    const pad = (length) => ' '.repeat(Math.max(0, length));
    const leftPart = (row) => {
      const chars = new Array(DOG_OFFSET).fill(' ');
      const slot = zByRow.get(row);
      if (slot) {
        chars[slot.col] = hex(BLUE_300, slot.char);
      }
      return chars.join('');
    };
    const border = (text) => c.dim(text);

    const rows = [];
    rows.push(leftPart(0) + border(`.${'-'.repeat(SCREEN_INNER)}.`));
    const dots = `${hex(DOT_RED, 'o')} ${hex(DOT_YELLOW, 'o')} ${hex(
      DOT_GREEN,
      'o',
    )}`;
    const titleText =
      title === 'done!' ? c.bold(c.green(title)) : c.gray(title);
    rows.push(
      leftPart(1) +
        border('|') +
        ' ' +
        dots +
        '  ' +
        titleText +
        pad(SCREEN_INNER - 8 - title.length) +
        border('|'),
    );
    rows.push(leftPart(2) + border(`|${'-'.repeat(SCREEN_INNER)}|`));
    tasks.forEach((task, i) => {
      let mark;
      let name;
      if (task.state === 'done') {
        mark = hex(BLUE_400, 'x');
        name = c.dim(task.label);
      } else if (task.state === 'failed') {
        mark = c.red('×');
        name = c.red(task.label);
      } else {
        mark = ' ';
        name = c.gray(task.label);
      }
      rows.push(
        leftPart(3 + i) +
          border('|') +
          ' [' +
          mark +
          '] ' +
          name +
          pad(SCREEN_INNER - 5 - task.label.length) +
          border('|'),
      );
    });
    const promptCursor = cursorOn ? hex(BLUE_400, '_') : ' ';
    rows.push(
      leftPart(3 + tasks.length) +
        border('|') +
        c.gray(' > ') +
        promptCursor +
        pad(SCREEN_INNER - 4) +
        border('|'),
    );
    DOG_LINES.forEach((dogLine, i) => {
      const right =
        i === 0
          ? pad(DOG_OFFSET - dogLine.length) + border(`'${'-'.repeat(SCREEN_INNER)}'`)
          : '';
      rows.push(c.brightWhite(dogLine) + right);
    });
    return rows.join('\n');
  };

  // Plays the animation while the sync runs. `steps` is filled in
  // progressively by the caller; rows tick on a fixed schedule so
  // the animation never depends on how fast the copies are.
  const createSyncAnimator = (steps) => {
    const thresholds = steps.map((_, i) => 2 + i * 3);
    const lastThreshold = thresholds[thresholds.length - 1];
    const endTick = lastThreshold + 7;
    const frameWidth = DOG_OFFSET + SCREEN_INNER + 2;
    const columns = process.stdout.columns || 80;
    const canAnimate = motion && columns >= frameWidth + 6;

    const stateAt = (tick) => ({
      tasks: steps.map((step, i) => ({
        label: step.label,
        state:
          tick >= thresholds[i] ? (step.ok === false ? 'failed' : 'done') : 'pending',
      })),
      title: tick >= lastThreshold ? 'done!' : 'yaawn',
      zIndexes: Z_PATTERN[tick % Z_PATTERN.length],
      cursorOn: Math.floor(tick / 2) % 2 === 0,
    });
    const finalState = () => ({
      tasks: steps.map((step) => ({
        label: step.label,
        state: step.ok === false ? 'failed' : 'done',
      })),
      title: 'done!',
      zIndexes: [0, 1, 2],
      cursorOn: true,
    });

    if (!canAnimate) {
      return {
        finish() {
          if (columns >= frameWidth + 6) {
            line(renderDogFrame(finalState()));
          } else {
            steps.forEach((step) =>
              log.step(`${step.label}: ${step.ok === false ? 'failed' : 'done'}`),
            );
          }
          return Promise.resolve();
        },
      };
    }

    let tick = 0;
    const redraw = createRedraw();
    const draw = () => {
      redraw(renderDogFrame(stateAt(tick)).split('\n'));
      tick += 1;
    };
    write('\x1b[?25l');
    draw();

    return {
      finish() {
        return new Promise((resolve) => {
          const timer = setInterval(() => {
            if (tick > endTick) {
              clearInterval(timer);
              write('\x1b[?25h');
              resolve();
            } else {
              draw();
            }
          }, TICK_MS);
        });
      },
    };
  };

  // --- Keyboard-driven prompts ---

  let keypressReady = false;
  const startKeyListener = (onKey) => {
    if (!keypressReady) {
      readline.emitKeypressEvents(process.stdin);
      keypressReady = true;
    }
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdin.on('keypress', onKey);
    return () => {
      process.stdin.removeListener('keypress', onKey);
      if (process.stdin.isTTY) {
        process.stdin.setRawMode(false);
      }
      process.stdin.pause();
    };
  };

  const restore = () => {
    if (interactive) {
      write('\x1b[?25h');
    }
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    process.stdin.pause();
  };

  const hardExit = () => {
    restore();
    line();
    line(c.dim('Install cancelled.'));
    process.exit(130);
  };

  if (interactive) {
    process.on('exit', () => write('\x1b[?25h'));
  }

  // Free-form text input. Resolves with the entered string ('' when
  // submitted empty) or null when aborted with esc.
  const text = ({ message, placeholder = '', hint = '' }) =>
    new Promise((resolve) => {
      let input = '';
      const redraw = createRedraw();
      const render = (final) => {
        const head = `${hex(BLUE_400, s.pointer)} ${c.bold(message)}`;
        if (final) {
          redraw([input === '' ? head : `${head} ${input}`]);
          return;
        }
        let shown;
        if (input === '' && placeholder) {
          shown = c.dim(placeholder);
        } else if (input.length > 60) {
          shown = `${s.ellipsis}${input.slice(-59)}`;
        } else {
          shown = input;
        }
        const lines = [`${head} ${shown}${c.inverse(' ')}`];
        if (hint) {
          lines.push(c.dim(`  ${hint}`));
        }
        redraw(lines);
      };
      function finish(value) {
        stop();
        render(true);
        resolve(value);
      }
      const stop = startKeyListener((str, key) => {
        if (key.ctrl && key.name === 'c') {
          return hardExit();
        }
        if (key.name === 'escape') {
          return finish(null);
        }
        if (key.name === 'return' || key.name === 'enter') {
          return finish(input);
        }
        if (key.name === 'backspace') {
          input = input.slice(0, -1);
        } else if (key.ctrl && key.name === 'u') {
          input = '';
        } else if (
          key.ctrl ||
          key.meta ||
          (key.name && key.name.length > 1 && key.name !== 'space')
        ) {
          // Arrows, tab, function keys, ... — ignored in a text input.
        } else if (str) {
          input += str.replace(/[\x00-\x1f\x7f]/g, '');
        } else {
          return;
        }
        render(false);
      });
      render(false);
    });

  // Arrow-key list with checkboxes. Resolves with the selected values
  // or null when aborted with esc.
  const multiselect = ({ message, options, hint = '' }) =>
    new Promise((resolve) => {
      let cursor = Math.max(0, options.findIndex((option) => !option.disabled));
      let offset = 0;
      const redraw = createRedraw();
      const render = (final, summary) => {
        if (final) {
          redraw([
            `${hex(BLUE_400, s.pointer)} ${c.bold(message)}${summary ? ` ${summary}` : ''}`,
          ]);
          return;
        }
        const lines = [`${hex(BLUE_400, s.pointer)} ${c.bold(message)}`];
        if (offset > 0) {
          lines.push(c.dim(`  ${s.ellipsis}`));
        }
        const end = Math.min(offset + MAX_VISIBLE_OPTIONS, options.length);
        for (let i = offset; i < end; i++) {
          const option = options[i];
          const pointer = i === cursor ? hex(BLUE_400, s.pointer) : ' ';
          const box = option.checked ? hex(BLUE_400, s.boxOn) : c.gray(s.boxOff);
          const label = i === cursor ? option.label : c.gray(option.label);
          const optionHint = option.hint ? ` ${c.dim(option.hint)}` : '';
          lines.push(`  ${pointer} ${box} ${label}${optionHint}`);
        }
        if (end < options.length) {
          lines.push(c.dim(`  ${s.ellipsis}`));
        }
        if (hint) {
          lines.push(c.dim(`  ${hint}`));
        }
        redraw(lines);
      };
      function finish(value) {
        stop();
        if (value === null) {
          render(true, c.dim('(skipped)'));
        } else {
          render(
            true,
            value.length ? c.dim(`${value.length} selected`) : c.dim('none selected'),
          );
        }
        resolve(value);
      }
      const stop = startKeyListener((str, key) => {
        if (key.ctrl && key.name === 'c') {
          return hardExit();
        }
        if (key.name === 'escape') {
          return finish(null);
        }
        if (key.name === 'return' || key.name === 'enter') {
          return finish(
            options.filter((option) => option.checked).map((option) => option.value),
          );
        }
        const plain = str && !key.ctrl && !key.meta;
        if (key.name === 'up' || (plain && str === 'k')) {
          cursor = (cursor - 1 + options.length) % options.length;
        } else if (key.name === 'down' || (plain && str === 'j')) {
          cursor = (cursor + 1) % options.length;
        } else if (key.name === 'space') {
          options[cursor].checked = !options[cursor].checked;
        } else if (plain && str === 'a') {
          const all = options.every((option) => option.checked);
          options.forEach((option) => {
            option.checked = !all;
          });
        } else if (plain && str === 'i') {
          options.forEach((option) => {
            option.checked = !option.checked;
          });
        } else {
          return;
        }
        if (cursor < offset) {
          offset = cursor;
        }
        if (cursor >= offset + MAX_VISIBLE_OPTIONS) {
          offset = cursor - MAX_VISIBLE_OPTIONS + 1;
        }
        render(false);
      });
      render(false);
    });

  const intro = (version) => {
    line(
      `${hex(BRAND, s.diamond)} ${gradient('yaawn', [BLUE_300, BRAND, BLUE_800])} ${c.dim(
        `@yaawn/agent-skills v${version}`,
      )}`,
    );
    line(c.dim('  Installing skills, instructions, output styles and issue templates...'));
    line();
  };

  const outro = () => {
    line();
    log.success('All set — yaawn is installed.');
    line(c.bold('  Next steps:'));
    line(
      c.dim(
        `    1. Review ${c.cyan('.yaawn/yaawn-definition-of-done.md')} and ${c.cyan(
          '.yaawn/yaawn-verification-commands.md',
        )}`,
      ),
    );
    line(
      c.dim(
        `    2. Commit ${c.cyan('.agents/')}, ${c.cyan('.yaawn/')} and ${c.cyan(
          '.github/',
        )} — they're meant to be tracked`,
      ),
    );
    line(c.dim(`    3. Start your first plan: ${hex(BLUE_400, '/yaawn-create-plan <issue>')}`));
  };

  return {
    interactive,
    color: useColor,
    c,
    s,
    gradient,
    log,
    line,
    section,
    note,
    hintKeys,
    text,
    multiselect,
    intro,
    outro,
    createSyncAnimator,
    restore,
  };
}

module.exports = { createUi };
