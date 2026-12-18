import { describe, expect, it, vi } from 'vitest';
import { AiAssistantService } from './ai-assistant.service.js';

function fixture(answer: string) {
  const ai = { reserve: vi.fn().mockResolvedValue(true), settle: vi.fn().mockResolvedValue(12) };
  const generate = vi.fn().mockResolvedValue({ text: answer, inputTokens: 10, outputTokens: 2 });
  const settings = { effective: async () => ({ enabled: true, providerId: 'fake', model: 'small' }), today: () => '2026-12-18' };
  const registry = { modelFor: () => ({ generate }), list: () => [] };
  const service = new AiAssistantService(
    ...([ai, settings, registry, null, null, null, null, { AI_DAILY_TOKENS_PER_USER: 20000 }] as unknown as ConstructorParameters<
      typeof AiAssistantService
    >),
  );
  const run = (text: string) => service.summarizeMeeting({ userId: 'user' } as never, { workspaceId: 'workspace' } as never, text);
  return { ai, generate, run };
}

describe('summarizeMeeting', () => {
  it('uses the caller budget and returns validated suggestions', async () => {
    const result = { summary: 'Launch approved', decisions: ['Ship'], actionItems: [{ text: 'Publish notes', owner: 'Lee' }] };
    const { run, ai } = fixture(JSON.stringify(result));
    expect(await run('Lee: Ship today. I will publish notes.')).toEqual(result);
    expect(ai.reserve).toHaveBeenCalledWith('workspace', 'user', '2026-12-18', expect.any(Number), 20000);
  });
  it('rejects malformed model output after accounting for usage', async () => {
    const { run, ai } = fixture('{"summary":17}');
    await expect(run('Discuss rollout')).rejects.toThrow(/invalid meeting minutes/);
    expect(ai.settle).toHaveBeenCalledOnce();
  });
  it('blocks empty or oversized input before calling a provider', async () => {
    const { run, generate } = fixture('');
    for (const input of ['  ', 'x'.repeat(24001)]) await expect(run(input)).rejects.toThrow();
    expect(generate).not.toHaveBeenCalled();
  });
});
