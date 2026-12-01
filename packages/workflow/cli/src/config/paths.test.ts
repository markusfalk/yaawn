import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { contain, fill, PathEscapeError } from './index.js';

describe('contain', () => {
  let root: string;
  let outside: string;

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-contain-root-')));
    outside = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-contain-outside-')));
    await fs.symlink(outside, path.join(root, 'link'));
    await fs.mkdir(path.join(root, 'inner'));
    await fs.symlink(path.join(root, 'inner'), path.join(root, 'alias'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  });

  it.each([
    ['nested file', ['.agents', 'skills/yaawn-x']],
    ['root itself', []],
    ['internal symlink', ['alias', 'file.md']],
  ])('accepts a %s', (_name, elements) => {
    expect(contain(root, ...elements)).toBe(path.join(root, ...elements.flatMap((element) => element.split('/'))));
  });

  it.each([
    ['parent escape', ['..', 'x']],
    ['nested escape', ['a/../../x']],
    ['absolute', ['/etc/passwd']],
    ['symlink escape', ['link', 'file.md']],
  ])('rejects a %s', (_name, elements) => {
    expect(() => contain(root, ...elements)).toThrow(PathEscapeError);
  });
});

describe('fill', () => {
  it('replaces every placeholder with its value', () => {
    expect(fill('v{version} for {name}', { version: '1.0', name: 'x' })).toBe('v1.0 for x');
  });
});
