import { describe, expect, it } from 'vitest';
// The only place the CLI reads the payload: the run-metrics line is the contract between the two,
// and this test keeps the cause ids on both sides of it in line. Production CLI code never imports from agents/.
import {
  FAILURE_CAUSES as PAYLOAD_CAUSES,
  UNKNOWN_CAUSE as PAYLOAD_UNKNOWN_CAUSE,
} from '../../../agents/skills/yaawn-implement/scripts/failure-causes.js';
import { FAILURE_CAUSES } from './failure-causes.js';

describe('metrics: failure cause contract', () => {
  it('holds exactly the cause ids the overnight run records', () => {
    expect(Object.keys(FAILURE_CAUSES).sort()).toEqual([...PAYLOAD_CAUSES].sort());
  });

  it("lists no cause for the run's unknown cause, so it reads as cause unknown", () => {
    expect(Object.hasOwn(FAILURE_CAUSES, PAYLOAD_UNKNOWN_CAUSE)).toBe(false);
  });

  it.each([
    ['unlistable-files', 'metricsCauseUnlistableFiles'],
    ['review-listing-failed', 'metricsCauseReviewListingFailed'],
  ])('counts the review listing cause %s as inside the run and tied to no agent', (id, messageKey) => {
    expect(Object.hasOwn(FAILURE_CAUSES, id)).toBe(true);
    expect(FAILURE_CAUSES[id as keyof typeof FAILURE_CAUSES]).toEqual({ messageKey, side: 'inside', agentTied: false });
  });

  it('counts a yaawn defect as outside the project and tied to no agent', () => {
    expect(Object.hasOwn(FAILURE_CAUSES, 'yaawn-defect')).toBe(true);
    expect(FAILURE_CAUSES['yaawn-defect' as keyof typeof FAILURE_CAUSES]).toEqual({
      messageKey: 'metricsCauseYaawnDefect',
      side: 'outside',
      agentTied: false,
    });
  });
});
