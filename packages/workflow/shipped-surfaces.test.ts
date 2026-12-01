import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

// Guards that no shipped or user-facing surface of the package names the
// retired GitHub Copilot agent, and that the docs name Google Antigravity only
// as experimental. Lives at the package root, outside every
// scanned folder, so its own pattern is never scanned; paths resolve from the
// repository root. History keeps its mentions on purpose: research/, ADRs,
// .agents/skills/ and the index.html changelog are not scanned here (the
// changelog is checked in review).
const SHIPPED_FOLDERS = [
  'packages/workflow/agents',
  'packages/workflow/cli/src',
  'packages/workflow/config',
  'packages/workflow/github',
  'packages/workflow/yaawn',
];

const SHIPPED_FILES = ['packages/workflow/package.json', 'packages/workflow/README.md'];

const RETIRED_AGENT = /copilot/i;

// Tests that prove copilot is rejected must name it. Only these files may.
const REJECTION_TESTS = [
  'packages/workflow/cli/src/cli/run-install.test.ts',
  'packages/workflow/cli/src/cli/run.test.ts',
  'packages/workflow/cli/src/config/config.test.ts',
];

function filesIn(folder: string): string[] {
  return readdirSync(path.resolve(process.cwd(), folder), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(process.cwd(), path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    );
}

function mentionsRetiredAgent(file: string): boolean {
  return RETIRED_AGENT.test(readFileSync(path.resolve(process.cwd(), file), 'utf8'));
}

const scannedFiles = [...SHIPPED_FOLDERS.flatMap(filesIn), ...SHIPPED_FILES];

describe('shipped surfaces', () => {
  it('scans every shipped folder and file', () => {
    expect(scannedFiles).toEqual(expect.arrayContaining(SHIPPED_FILES));
    expect(scannedFiles.length).toBeGreaterThan(SHIPPED_FILES.length);
  });

  it('mention no copilot outside the tests that prove it is rejected', () => {
    const mentioning = scannedFiles
      .filter((file) => !REJECTION_TESTS.includes(file))
      .filter(mentionsRetiredAgent);
    expect(mentioning).toEqual([]);
  });

  it('allow only rejection tests that still mention copilot', () => {
    expect(REJECTION_TESTS.filter((file) => !mentionsRetiredAgent(file))).toEqual([]);
  });
});

// The docs surfaces that list the supported agents. Antigravity ships
// experimental: every mention in their prose reads "Antigravity (experimental)",
// never as fully supported. Code (file names, commands, lines to copy) and the
// index.html changelog — release history, checked in review — are skipped.
const AGENT_DOCS = ['index.html', 'packages/workflow/README.md'];

const EXPERIMENTAL_AGENT = 'Antigravity (experimental)';

const CODE_SPANS = /<code\b[^>]*>[\s\S]*?<\/code>|<pre\b[^>]*>[\s\S]*?<\/pre>|```[\s\S]*?```|`[^`]*`/g;

const CHANGELOG_SECTION = /<section\b[^>]*\bid="changelog"[\s\S]*?<\/section>/;

function agentDocsProse(text: string): string {
  return text.replace(CHANGELOG_SECTION, '').replace(CODE_SPANS, ' ').replace(/\s+/g, ' ');
}

function unmarkedAntigravityMentions(prose: string): string[] {
  return [...prose.matchAll(/.{0,40}Antigravity(?! \(experimental\)).{0,40}/g)].map(([mention]) => mention);
}

function proseOf(file: string): string {
  return agentDocsProse(readFileSync(path.resolve(process.cwd(), file), 'utf8'));
}

describe('Antigravity in the agent docs', () => {
  it.each(AGENT_DOCS)('%s lists Antigravity as experimental', (file) => {
    expect(proseOf(file)).toContain(EXPERIMENTAL_AGENT);
  });

  it.each(AGENT_DOCS)('%s names Antigravity only as experimental', (file) => {
    expect(unmarkedAntigravityMentions(proseOf(file))).toEqual([]);
  });

  it('flags a mention without the experimental mark, across line breaks too', () => {
    const prose = agentDocsProse('Claude, Codex and Google\n  Antigravity are fully supported.');
    expect(unmarkedAntigravityMentions(prose)).toEqual(['Claude, Codex and Google Antigravity are fully supported.']);
  });

  it('accepts the experimental mark when a line break splits it', () => {
    expect(unmarkedAntigravityMentions(agentDocsProse('Google Antigravity\n  (experimental) runs lanes.'))).toEqual([]);
  });

  it('skips code, file names and the changelog section', () => {
    const text = [
      'Run <code>Antigravity login</code> and `Antigravity only: read it`.',
      '<section class="section" id="changelog"><li>Antigravity support</li></section>',
      '<p>Google Antigravity (experimental)</p>',
    ].join('\n');
    expect(unmarkedAntigravityMentions(agentDocsProse(text))).toEqual([]);
  });
});
