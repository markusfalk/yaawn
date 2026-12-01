import { describe, expect, it } from 'vitest';
import { dropDebugFlag, parseLaunchRequest } from './launch-request.js';

describe('parseLaunchRequest', () => {
  it('parses issue numbers into a request without a debug option', () => {
    expect(parseLaunchRequest(['96'])).toEqual({
      issues: [96],
      ready: false,
      maxParallel: null,
    });
  });

  it('still accepts --debug alongside issue numbers and ignores it', () => {
    expect(parseLaunchRequest(['96', '--debug', '97'])).toEqual({
      issues: [96, 97],
      ready: false,
      maxParallel: null,
    });
  });

  it('still accepts --debug with --ready and --max-parallel and ignores it', () => {
    expect(
      parseLaunchRequest(['--ready', '--debug', '--max-parallel', '2']),
    ).toEqual({
      issues: [],
      ready: true,
      maxParallel: 2,
    });
  });

  it('still rejects an unknown flag', () => {
    expect(() => parseLaunchRequest(['96', '--verbose'])).toThrow(
      'unexpected flag "--verbose"',
    );
  });
});

describe('dropDebugFlag', () => {
  it('drops a legacy --debug and keeps the remaining arguments', () => {
    expect(dropDebugFlag(['96', '--debug'])).toEqual(['96']);
  });

  it('passes arguments through when --debug is absent', () => {
    expect(dropDebugFlag(['96'])).toEqual(['96']);
  });

  it('drops every repeated --debug', () => {
    expect(dropDebugFlag(['--debug', '96', '--debug'])).toEqual(['96']);
  });
});
