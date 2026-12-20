import { describe, expect, it } from 'vitest';
import { engineeringRows } from './engineering-feed.js';
describe('engineering feeds', () => {
  it('separates review approval from a clean merge', () => {
    const base = {
      number: 1,
      title: 'Review',
      updatedAt: '2026-01-01T00:00:00Z',
      author: null,
      isDraft: false,
      reviewDecision: 'APPROVED',
      mergeStateStatus: 'BLOCKED',
    };
    const nodes = [
      base,
      { ...base, mergeStateStatus: 'CLEAN' },
      { ...base, isDraft: true },
      { ...base, reviewDecision: 'CHANGES_REQUESTED' },
    ];
    expect(engineeringRows({ data: { repository: { pullRequests: { nodes } } } }, false).map((r) => r.state)).toEqual([
      'Approved · check merge status',
      'Ready to merge',
      'Draft',
      'Changes requested',
    ]);
  });
  it('keeps inactive deployments distinct from active commits', () => {
    const nodes = [
      {
        databaseId: 21,
        environment: 'staging',
        createdAt: '2026-01-01T00:00:00Z',
        state: 'INACTIVE',
        latestStatus: { state: 'SUCCESS' },
        commit: null,
      },
    ];
    expect(engineeringRows({ data: { repository: { deployments: { nodes } } } }, true)[0]?.state).toBe('INACTIVE');
  });
  it('rejects partial GitHub responses that contain errors', () => {
    expect(() =>
      engineeringRows({ errors: [{ message: 'denied' }], data: { repository: { deployments: { nodes: [] } } } }, true),
    ).toThrow();
  });
});
