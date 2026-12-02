import { execFileSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  awaitCommand,
  runCommand,
  workingTreeFingerprint,
} from './yaawn-verification.js';

// "f\xff.txt": 0xff never occurs in UTF-8.
const nonUtf8Name = Buffer.from([0x66, 0xff, 0x2e, 0x74, 0x78, 0x74]);
const nonUtf8Path = (parent: string): Buffer =>
  Buffer.concat([Buffer.from(`${parent}/`), nonUtf8Name]);

// Linux filesystems store any non-NUL bytes; macOS APFS rejects a name that
// is not valid UTF-8 (EILSEQ), so tests that need one skip there.
const acceptsNonUtf8Names = (): boolean => {
  const probeDir = mkdtempSync(path.join(tmpdir(), 'yaawn-name-probe-'));
  try {
    writeFileSync(nonUtf8Path(probeDir), '');
    return true;
  } catch {
    return false;
  } finally {
    rmSync(probeDir, { recursive: true, force: true });
  }
};

describe('workingTreeFingerprint', () => {
  let dir: string;

  const git = (...args: string[]): void => {
    execFileSync(
      'git',
      [
        '-c',
        'user.name=yaawn',
        '-c',
        'user.email=yaawn@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: dir, stdio: 'ignore' },
    );
  };
  const write = (file: string, content: string): void => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-fingerprint-'));
    git('init', '-q');
    write('src/app.ts', 'export const app = 1;\n');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('is unchanged after a commit of the same content', () => {
    const before = workingTreeFingerprint(dir);
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', 'same content');

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it('changes after an edit', () => {
    const before = workingTreeFingerprint(dir);
    write('src/app.ts', 'export const app = 2;\n');

    expect(workingTreeFingerprint(dir)).not.toBe(before);
  });

  it('changes after a new untracked file', () => {
    const before = workingTreeFingerprint(dir);
    write('src/new.ts', 'export const added = true;\n');

    expect(workingTreeFingerprint(dir)).not.toBe(before);
  });

  it('ignores files under .yaawn/plans and .yaawn/metrics', () => {
    const before = workingTreeFingerprint(dir);
    write('.yaawn/plans/yaawn-1-progress.md', '- [x] Step 1\n');
    write('.yaawn/metrics/yaawn-1.json', '{}\n');

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it('ignores files under a gitignored .yaawn/plans without throwing', () => {
    write('.gitignore', '.yaawn/plans/\n');
    const before = workingTreeFingerprint(dir);
    write('.yaawn/plans/yaawn-1-progress.md', '- [x] Step 1\n');

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it('ignores files under a gitignored .yaawn/metrics without throwing', () => {
    write('.gitignore', '.yaawn/metrics/\n');
    const before = workingTreeFingerprint(dir);
    write('.yaawn/metrics/yaawn-1.json', '{}\n');

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it('changes after a source edit while .yaawn/plans is gitignored', () => {
    write('.gitignore', '.yaawn/plans/\n');
    write('.yaawn/plans/yaawn-1-progress.md', '- [ ] Step 1\n');
    const before = workingTreeFingerprint(dir);
    write('src/app.ts', 'export const app = 2;\n');

    expect(workingTreeFingerprint(dir)).not.toBe(before);
  });

  it('is unchanged after a plans edit while .yaawn/plans is gitignored', () => {
    write('.gitignore', '.yaawn/plans/\n');
    write('.yaawn/plans/yaawn-1-progress.md', '- [ ] Step 1\n');
    const before = workingTreeFingerprint(dir);
    write('.yaawn/plans/yaawn-1-progress.md', '- [x] Step 1\n');

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it.skipIf(!acceptsNonUtf8Names())(
    'changes after a new untracked file whose name is not valid UTF-8',
    () => {
      const before = workingTreeFingerprint(dir);
      writeFileSync(nonUtf8Path(dir), 'added\n');

      expect(workingTreeFingerprint(dir)).not.toBe(before);
    },
  );

  it("leaves the repository's own index untouched", () => {
    workingTreeFingerprint(dir);
    const staged = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: dir,
      encoding: 'utf-8',
    });

    expect(staged).toBe('');
  });
});

describe('runCommand', () => {
  let dir: string;
  let log: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-runner-'));
    log = path.join(dir, 'step-1.log');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('passes a command that exits 0 within its timeout', async () => {
    const run = await runCommand('true', log, { timeoutMs: 5_000 });

    expect(run).toEqual({ outcome: 'passed', exitCode: 0 });
  });

  it('fails an own failure without a cause', async () => {
    const run = await runCommand('exit 1', log, { timeoutMs: 5_000 });

    expect(run).toEqual({ outcome: 'failed', exitCode: 1 });
  });

  it('kills a command that runs past its timeout and fails it', async () => {
    const started = Date.now();
    const run = await runCommand('sleep 30', log, { timeoutMs: 200 });

    expect(run).toEqual({ outcome: 'failed', exitCode: null, cause: 'timed-out' });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(readFileSync(log, 'utf-8')).toContain('timed out after 200 ms');
  });

  it('kills a command that ignores the stop signal after the grace period', async () => {
    const run = await runCommand("trap '' TERM; sleep 30", log, {
      timeoutMs: 200,
      killGraceMs: 200,
    });

    expect(run).toEqual({ outcome: 'failed', exitCode: null, cause: 'timed-out' });
  });

  it('reports a command the shell cannot find as failed with exit 127', async () => {
    const run = await runCommand('yaawn-no-such-tool-120', log, {
      timeoutMs: 5_000,
    });

    expect(run).toEqual({ outcome: 'failed', exitCode: 127 });
  });

  it('notes in the log that a command the shell cannot find could not run', async () => {
    await runCommand('yaawn-no-such-tool-120', log, { timeoutMs: 5_000 });

    expect(readFileSync(log, 'utf-8')).toContain('command could not run: exit 127');
  });

  it('reports a command that cannot be executed as failed with exit 126', async () => {
    const script = path.join(dir, 'not-executable.sh');
    writeFileSync(script, '#!/bin/sh\nexit 0\n');
    chmodSync(script, 0o644);

    const run = await runCommand(script, log, { timeoutMs: 5_000 });

    expect(run).toEqual({ outcome: 'failed', exitCode: 126 });
  });

  it('never records an interrupted command as a pass', async () => {
    const run = await runCommand('kill -TERM $$', log, { timeoutMs: 5_000 });

    expect(run.outcome).toBe('interrupted');
  });
});

describe('awaitCommand', () => {
  it('reports a spawn error as failed without an exit code', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'yaawn-runner-'));
    const log = path.join(dir, 'step-1.log');
    try {
      const child = spawn('yaawn-no-such-binary-120', { detached: true });

      const run = await awaitCommand(child, log);

      expect(run).toEqual({ outcome: 'failed', exitCode: null });
      expect(readFileSync(log, 'utf-8')).toContain('failed to start');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
