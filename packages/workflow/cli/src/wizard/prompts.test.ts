import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  KIND_NUMBER,
  KIND_OPTIONS_MULTISELECT,
  loadConfig,
  REVIEW_CYCLES_SECTION_ID,
  REVIEW_PERSPECTIVES_SECTION_ID,
  type Section as SectionSpec,
  type SectionKind,
} from '../config/index.js';
import { type CheckboxChoice, clackPrompts, type Prompts, runWizard } from './prompts.js';
import { Section } from './section.js';
import { Wizard } from './wizard.js';

const messages = loadConfig(fileURLToPath(new URL('../../..', import.meta.url))).wizard.messages;

const fallback = { repoAgents: [], verificationOpensPullRequest: true, languages: [] } as const;

function spec(id: string, kind: SectionKind, title: string): SectionSpec {
  return { id, title, description: '', kind, targetFile: '', placeholder: '', options: [], default: '' };
}

function unexpected(question: string): () => Promise<never> {
  return () => Promise.reject(new Error(`unexpected ${question} question`));
}

/** Resolves with fallback once ms have passed, so a prompt that never submits fails an assertion instead of hanging. */
function after<T>(ms: number, fallbackValue: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(fallbackValue), ms));
}

class TextSink extends Writable {
  text = '';

  override _write(
    chunk: unknown,
    _encoding: BufferEncoding,
    done: (error?: Error | null) => void,
  ): void {
    this.text += String(chunk);
    done();
  }
}

/** Runs the clack select with the choices, submits the first option and returns what it drew. */
async function drawnSelect(
  choices: readonly { value: string; name: string; styled?: string }[],
): Promise<string> {
  const input = new PassThrough();
  const output = new TextSink();
  const answer = clackPrompts.select(
    { message: 'Pick', choices },
    { input, output },
  );
  setTimeout(() => input.write('\r'), 10);
  await answer;
  return output.text;
}

describe('clackPrompts.select', () => {
  it('draws a styled name with its colour codes', async () => {
    const drawn = await drawnSelect([
      { value: 'a', name: '● #1', styled: '\u001b[31m●\u001b[39m #1' },
      { value: 'b', name: '  #2' },
    ]);

    expect(drawn).toContain('\u001b[31m●\u001b[39m #1');
  });

  it('draws the sanitized name when the styled name adds more than colour codes', async () => {
    const drawn = await drawnSelect([
      { value: 'a', name: '#1', styled: '\u001b]0;pwned\u0007#1' },
      { value: 'b', name: '#2', styled: '\u001b[31m#3\u001b[39m' },
    ]);

    expect(drawn).not.toContain('pwned');
    expect(drawn).not.toContain('#3');
    expect(drawn).toContain('#1');
    expect(drawn).toContain('#2');
  });
});

describe('clackPrompts.input', () => {
  it('shows the default and returns it when the answer is empty', async () => {
    const input = new PassThrough();
    const output = new TextSink();
    const answer = clackPrompts.input(
      { message: 'review model', default: 'gpt-5.3-codex' },
      { input, output },
    );
    setTimeout(() => input.write('\r'), 10);

    expect(await answer).toBe('gpt-5.3-codex');
    expect(output.text).toContain('gpt-5.3-codex');
  });
});

describe('clackPrompts.checkbox', () => {
  it('submits an empty selection when nothing is required', async () => {
    const input = new PassThrough();
    const output = new TextSink();
    const answer = clackPrompts.checkbox(
      { message: 'Perspectives', choices: [{ value: 'a', name: 'A', checked: false }], required: false },
      { input, output },
    );
    setTimeout(() => input.write('\r'), 10);

    const submitted = await Promise.race([answer, after(500, 'not submitted')]);
    input.write('\u0003');
    await answer.catch(() => undefined);

    expect(submitted).toEqual([]);
  });

  it('shows the hint of the focused choice', async () => {
    const input = new PassThrough();
    const output = new TextSink();
    const answer = clackPrompts.checkbox(
      {
        message: 'Perspectives',
        choices: [{ value: 'a', name: 'A', checked: true, hint: 'also the plan check' }],
      },
      { input, output },
    );
    setTimeout(() => input.write('\r'), 10);
    await answer;

    expect(output.text).toContain('also the plan check');
  });
});

describe('runWizard: review perspectives and cycles', () => {
  it('asks the perspectives with nothing required, each choice with its hint, the note right above', async () => {
    const output = new TextSink();
    const asked: { required: boolean | undefined; choices: readonly CheckboxChoice<string>[]; shownBefore: string }[] = [];
    const prompts: Prompts = {
      select: unexpected('select'),
      input: unexpected('input'),
      checkbox: async <Value>(config: {
        message: string;
        choices: readonly CheckboxChoice<Value>[];
        required?: boolean;
      }) => {
        asked.push({
          required: config.required,
          choices: config.choices as unknown as readonly CheckboxChoice<string>[],
          shownBefore: output.text,
        });
        return [];
      },
    };
    const section = new Section(spec(REVIEW_PERSPECTIVES_SECTION_ID, KIND_OPTIONS_MULTISELECT, 'Review Perspectives'), {
      options: [
        { value: 'correctness', label: 'Correctness & robustness', hint: 'Also the plan check.', selected: true },
        { value: 'security', label: 'Security & privacy', hint: 'Secrets.', selected: true },
      ],
      note: 'Six perspectives now.',
    });

    const result = await runWizard(new Wizard([section]), { messages, fallback, prompts, context: { output } });

    expect(asked).toHaveLength(1);
    expect(asked[0]?.required).toBe(false);
    expect(asked[0]?.choices).toEqual([
      { value: 'correctness', name: 'Correctness & robustness', hint: 'Also the plan check.', checked: true },
      { value: 'security', name: 'Security & privacy', hint: 'Secrets.', checked: true },
    ]);
    const shownBefore = asked[0]?.shownBefore ?? '';
    expect(shownBefore.indexOf('Six perspectives now.')).toBeGreaterThan(shownBefore.indexOf('Review Perspectives'));
    expect(result.reviewPerspectives).toEqual({ correctness: false, security: false });
  });

  function cyclesWizard(): Wizard {
    return new Wizard([new Section(spec(REVIEW_CYCLES_SECTION_ID, KIND_NUMBER, 'Review Cycles'), { preset: 1 })]);
  }

  it('refuses 0, -2, 1.5 and three as review cycles and accepts 3', async () => {
    const verdicts: Record<string, boolean | string> = {};
    const answers = ['3'];
    const prompts: Prompts = {
      select: unexpected('select'),
      checkbox: unexpected('checkbox'),
      input: async (config) => {
        for (const typed of ['0', '-2', '1.5', 'three', '3']) {
          verdicts[typed] = (await config.validate?.(typed)) ?? true;
        }
        return answers.shift() ?? '';
      },
    };

    const result = await runWizard(cyclesWizard(), { messages, fallback, prompts, context: { output: new TextSink() } });

    expect(verdicts).toEqual({
      '0': messages.numberInvalid,
      '-2': messages.numberInvalid,
      '1.5': messages.numberInvalid,
      three: messages.numberInvalid,
      '3': true,
    });
    expect(messages.numberInvalid).toEqual(expect.any(String));
    expect(result.reviewCycles).toBe(3);
  });

  it('shows the preset number and keeps it on an empty answer', async () => {
    const defaults: (string | undefined)[] = [];
    const prompts: Prompts = {
      select: unexpected('select'),
      checkbox: unexpected('checkbox'),
      input: async (config) => {
        defaults.push(config.default);
        return '';
      },
    };

    const result = await runWizard(cyclesWizard(), { messages, fallback, prompts, context: { output: new TextSink() } });

    expect(defaults).toEqual(['1']);
    expect(result.reviewCycles).toBe(1);
  });
});
