import { AI_LIMITS } from '@taskflow/shared-types';
import { expect, it, vi } from 'vitest';
import { aiApi } from './ai.api';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/core/api/graphql-client', () => ({ graphql: request }));

it('includes late speakers and decisions beyond the per-request transcript budget', async () => {
  const first = 'A: ' + 'x'.repeat(AI_LIMITS.sourceChars - 6);
  const last = 'B: I will publish the report.';
  request
    .mockResolvedValueOnce({ summarizeMeeting: { summary: 'First', decisions: ['Proceed'], actionItems: [] } })
    .mockResolvedValueOnce({
      summarizeMeeting: { summary: 'Last', decisions: ['Proceed'], actionItems: [{ text: 'Publish the report', owner: 'B' }] },
    });
  const minutes = await aiApi.meetingMinutes('workspace', first + '\n' + last);
  expect(request.mock.calls.map((call) => call[1].transcript)).toEqual([first, last]);
  expect(minutes.decisions).toEqual(['Proceed']);
  expect(minutes.actionItems).toEqual([{ text: 'Publish the report', owner: 'B' }]);
});
