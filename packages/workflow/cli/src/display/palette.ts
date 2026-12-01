import process from 'node:process';

const RESET_FOREGROUND = '\u001b[39m';
const BOLD = '\u001b[1m';
const RESET_BOLD_FAINT = '\u001b[22m';
const FAINT = '\u001b[2m';
const UNDERLINE = '\u001b[4m';
const RESET_UNDERLINE = '\u001b[24m';
const YELLOW = '\u001b[33m';
const RED = '\u001b[31m';
const ORANGE = '#ff8700';
const TRUE_COLOR_DEPTH = 2 ** 24;
const ANSI_256_DEPTH = 256;
const HEX_COLOR = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/;

/** The stream colours are written to; hasColors reflects NO_COLOR, FORCE_COLOR and TERM. */
export interface ColorTarget {
  readonly isTTY?: boolean;
  hasColors?(depth?: number): boolean;
}

type Paint = (text: string) => string;

const plain: Paint = (text) => text;

/** Styles for the installer output; every style degrades to plain text on terminals without colour. */
export class Palette {
  /** Whether the styles write colour codes; false for NO_COLOR and terminals without colour. */
  readonly colors: boolean;
  readonly title: Paint;
  /** Bold, without the brand colour: a heading below a title. */
  readonly heading: Paint;
  /** The title, underlined: the focused choice of a list. */
  readonly selected: Paint;
  readonly brand: Paint;
  readonly muted: Paint;
  readonly warning: Paint;
  readonly danger: Paint;
  /** Orange on terminals with 256 colours or more, yellow on the 16 basic colours. */
  readonly caution: Paint;

  constructor(brandColor: string, target: ColorTarget, env: NodeJS.ProcessEnv = process.env) {
    const colors = supportsColor(target, env);
    this.colors = colors;
    const brandCode = colors ? foregroundCode(brandColor, target) : undefined;
    this.brand = brandCode === undefined ? plain : wrap(brandCode, RESET_FOREGROUND);
    this.title = colors ? (text) => wrap(BOLD, RESET_BOLD_FAINT)(this.brand(text)) : plain;
    this.heading = colors ? wrap(BOLD, RESET_BOLD_FAINT) : plain;
    this.selected = colors ? (text) => wrap(UNDERLINE, RESET_UNDERLINE)(this.title(text)) : plain;
    this.muted = colors ? wrap(FAINT, RESET_BOLD_FAINT) : plain;
    this.warning = colors ? wrap(YELLOW, RESET_FOREGROUND) : plain;
    this.danger = colors ? wrap(RED, RESET_FOREGROUND) : plain;
    this.caution = colors ? wrap(foregroundCode(ORANGE, target) ?? YELLOW, RESET_FOREGROUND) : plain;
  }
}

function supportsColor(target: ColorTarget, env: NodeJS.ProcessEnv): boolean {
  const noColor = env['NO_COLOR'];
  if (noColor !== undefined && noColor !== '') {
    return false;
  }
  return target.isTTY === true && target.hasColors?.() === true;
}

function foregroundCode(hex: string, target: ColorTarget): string | undefined {
  const rgb = parseHex(hex);
  if (rgb === undefined) {
    return undefined;
  }
  if (target.hasColors?.(TRUE_COLOR_DEPTH) === true) {
    return `\u001b[38;2;${rgb.join(';')}m`;
  }
  if (target.hasColors?.(ANSI_256_DEPTH) === true) {
    return `\u001b[38;5;${toAnsi256(rgb)}m`;
  }
  return undefined;
}

function parseHex(hex: string): [number, number, number] | undefined {
  const match = HEX_COLOR.exec(hex);
  if (match === null) {
    return undefined;
  }
  const [, red = '', green = '', blue = ''] = match;
  return [Number.parseInt(red, 16), Number.parseInt(green, 16), Number.parseInt(blue, 16)];
}

/** Maps a colour onto the 6×6×6 cube of the 256-colour palette. */
function toAnsi256(rgb: [number, number, number]): number {
  const [red, green, blue] = rgb.map((channel) => Math.round((channel / 255) * 5));
  return 16 + 36 * (red ?? 0) + 6 * (green ?? 0) + (blue ?? 0);
}

function wrap(open: string, close: string): Paint {
  return (text) => (text === '' ? text : `${open}${text}${close}`);
}
