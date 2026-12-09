import type { MessageKey } from '../config/index.js';

/** Whether a failure came from outside the lane (logins, tools, disk, outages) or from the lane's own work. */
export type CauseSide = 'inside' | 'outside';

/** A known failure cause: the message naming it, its side, and whether a different agent could avoid it. */
export interface FailureCause {
  readonly messageKey: MessageKey;
  readonly side: CauseSide;
  readonly agentTied: boolean;
}

/** Every cause id a failed run line may record; any other id reads as cause unknown. */
export const FAILURE_CAUSES = {
  'agent-login': { messageKey: 'metricsCauseAgentLogin', side: 'outside', agentTied: true },
  'gh-login': { messageKey: 'metricsCauseGhLogin', side: 'outside', agentTied: false },
  'undeclared-tool': { messageKey: 'metricsCauseUndeclaredTool', side: 'outside', agentTied: false },
  'disk-full': { messageKey: 'metricsCauseDiskFull', side: 'outside', agentTied: false },
  'agent-outage': { messageKey: 'metricsCauseAgentOutage', side: 'outside', agentTied: true },
  'github-outage': { messageKey: 'metricsCauseGithubOutage', side: 'outside', agentTied: false },
  'yaawn-defect': { messageKey: 'metricsCauseYaawnDefect', side: 'outside', agentTied: false },
  'agent-not-ready': { messageKey: 'metricsCauseAgentNotReady', side: 'outside', agentTied: true },
  'main-conflict': { messageKey: 'metricsCauseMainConflict', side: 'inside', agentTied: false },
  'weakened-test': { messageKey: 'metricsCauseWeakenedTest', side: 'inside', agentTied: false },
  'blocked-step': { messageKey: 'metricsCauseBlockedStep', side: 'inside', agentTied: false },
  'gave-up': { messageKey: 'metricsCauseGaveUp', side: 'inside', agentTied: false },
  'unlistable-files': { messageKey: 'metricsCauseUnlistableFiles', side: 'inside', agentTied: false },
  'review-listing-failed': { messageKey: 'metricsCauseReviewListingFailed', side: 'inside', agentTied: false },
} as const satisfies Readonly<Record<string, FailureCause>>;

export type FailureCauseId = keyof typeof FAILURE_CAUSES;

/** The message of a failed line whose cause is "unknown" or an id outside the table. */
export const CAUSE_UNKNOWN_KEY: MessageKey = 'metricsCauseUnknown';

/** The message of a failed line without a cause key, as written before causes were recorded. */
export const CAUSE_NOT_RECORDED_KEY: MessageKey = 'metricsCauseNotRecorded';

export function isFailureCauseId(value: string): value is FailureCauseId {
  return Object.hasOwn(FAILURE_CAUSES, value);
}
