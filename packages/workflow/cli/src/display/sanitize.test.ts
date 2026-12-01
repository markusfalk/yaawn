import { describe, expect, it } from 'vitest';

import { sanitize } from './sanitize.js';

describe('sanitize', () => {
  it.each([
    ['a CSI sequence followed by text and a bell', 'a\u001b[2Jb\u0007', 'ab'],
    ['a colour code inside a word', 'co\u001b[31mdex\u0007', 'codex'],
    [
      'an OSC title ended by a bell',
      'evil\u001b]0;pwned\u0007 rest',
      'evil rest',
    ],
    [
      'an OSC hyperlink ended by a string terminator',
      'see \u001b]8;;https://example.com\u001b\\link',
      'see link',
    ],
    [
      'a C1 control sequence and a C1 control string',
      '\u009b31mc1\u009d0;title\u009cz',
      'c1z',
    ],
    ['a character set designation', '\u001b(Bok', 'ok'],
    ['a carriage return and a lone escape', 'line\r\u001b', 'line'],
  ])('strips %s and keeps the text around it', (_case, text, expected) => {
    expect(sanitize(text)).toBe(expected);
  });

  it('drops a control string that never ends up to the end of the text', () => {
    expect(sanitize('kept\u001b]0;never ends')).toBe('kept');
  });

  it('keeps tabs and line feeds', () => {
    expect(sanitize('a\tb\nc')).toBe('a\tb\nc');
  });
});
