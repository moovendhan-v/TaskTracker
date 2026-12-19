import type { ExtensionSessionResponse } from '@taskflow/shared-types';
import { expect, it, vi } from 'vitest';
import { availableDrafts, checkpoint, startDraft } from './meeting-drafts.js';

const values = vi.hoisted(() => new Map<string, unknown>());
vi.mock('./browser.js', () => ({
  ext: { storage: { session: {
    get: async (key: string | null) => key ? { [key]: values.get(key) } : Object.fromEntries(values),
    set: async (items: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(items)) values.set(key, value);
    },
  } } },
}));
vi.mock('./config.js', () => ({ getConnection: async () => ({ server: 'https://workspace.test', expiresAt: '2030-01-01' }) }));

it('keeps captions recoverable only for the original account and accessible space', async () => {
  const session: ExtensionSessionResponse = {
    user: { name: 'Avery', email: 'avery@example.test' },
    workspace: { id: 'work', name: 'Workspace' },
    projects: [{ id: 'product', name: 'Product' }],
    scopes: [],
    expiresAt: '2030-01-01',
  };
  const key = await startDraft(14, session, 'product');
  const lines = [{ speaker: 'Jordan', text: 'I can take this.', at: '10:00' }];
  const url = 'https://meet.google.com/example';
  await expect(checkpoint(key, lines, { url, tab: { id: 15 } })).rejects.toThrow('Draft unavailable');
  await checkpoint(key, lines, { url, tab: { id: 14 } });
  expect(await availableDrafts(session)).toMatchObject([{ key, spaceId: 'product', lines }]);
  expect(await availableDrafts({ ...session, user: { name: 'Sam', email: 'sam@example.test' } })).toEqual([]);
  expect(await availableDrafts({ ...session, projects: [] })).toEqual([]);
  values.delete(key);
  await expect(startDraft(14, session, 'product', key)).rejects.toThrow('start a new draft');
});
