import { describe, expect, it } from 'vitest';
import { isWsl } from './yaawn-platform.js';

describe('isWsl', () => {
  it.each([
    ['5.15.167.4-microsoft-standard-WSL2', 'WSL2'],
    ['4.4.0-22621-Microsoft', 'WSL1'],
  ])('is true for the %s kernel release (%s)', (release) => {
    expect(isWsl(release)).toBe(true);
  });

  it.each([
    ['24.1.0', 'macOS'],
    ['6.8.0-45-generic', 'Ubuntu'],
  ])('is false for the %s kernel release (%s)', (release) => {
    expect(isWsl(release)).toBe(false);
  });
});
