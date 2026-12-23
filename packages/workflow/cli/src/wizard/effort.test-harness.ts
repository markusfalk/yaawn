// Shared by the wizard tests: builds the effort settings a pre-v0.12 config
// saved, which the current types no longer allow.

import type { EffortSetting } from '../config/index.js';

/** A v0.11.x effort setting with per-model efforts the type no longer allows. */
export function leftoverEffort(value: unknown): EffortSetting {
  return value as EffortSetting;
}
