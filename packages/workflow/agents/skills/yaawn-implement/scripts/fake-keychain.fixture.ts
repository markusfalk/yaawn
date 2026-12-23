import { EventEmitter } from 'node:events';

// The keychain presence lookups the sign-in check spawns: macOS security and
// Linux secret-tool. A test answers them with a fake, so no real keychain is
// ever asked.
export const isKeychainLookup = (command: string): boolean =>
  command === '/usr/bin/security' || command === 'secret-tool';

// Both lookups name the service last.
export const lookedUpService = (args: readonly string[]): string =>
  String(args.at(-1));

// A keychain lookup against a fake keyring holding `services`: exits 0 when
// it holds the looked-up service, else 44 like security's "item not found".
export const fakeKeychainLookup = (
  args: readonly string[],
  services: ReadonlySet<string>,
): EventEmitter => {
  const lookup = new EventEmitter();
  queueMicrotask(() =>
    lookup.emit('close', services.has(lookedUpService(args)) ? 0 : 44),
  );
  return lookup;
};
