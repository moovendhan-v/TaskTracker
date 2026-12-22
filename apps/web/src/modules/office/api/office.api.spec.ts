import { LeaveOfficeDocument, OfficeHeartbeatDocument } from '@taskflow/sdk';
import { expect, it, vi } from 'vitest';
import { officeApi } from './office.api';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/core/api/graphql-client', () => ({ graphql: request }));

const person = { userId: 'u1', name: 'Dana', x: 1, y: 1, status: 'available', chosenStatus: 'available' };

it('sends a heartbeat only after an earlier leave has been answered, so leave cannot land last', async () => {
  const sent: string[] = [];
  let answerLeave: (value: unknown) => void = () => undefined;
  request.mockImplementation((document: unknown) => {
    if (document === LeaveOfficeDocument) {
      sent.push('leave');
      return new Promise((resolve) => (answerLeave = resolve));
    }
    if (document === OfficeHeartbeatDocument) sent.push('heartbeat');
    return Promise.resolve({ officeHeartbeat: person });
  });

  const left = officeApi.leave('w1');
  const back = officeApi.heartbeat('w1');
  await Promise.resolve();
  await Promise.resolve();
  expect(sent).toEqual(['leave']);

  answerLeave({ leaveOffice: true });
  await expect(left).resolves.toBe(true);
  await expect(back).resolves.toMatchObject({ userId: 'u1', status: 'available' });
  expect(sent).toEqual(['leave', 'heartbeat']);
});

it('keeps sending after a presence call fails', async () => {
  request.mockReset();
  request.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ officeHeartbeat: person });

  await expect(officeApi.leave('w1')).rejects.toThrow('network');
  await expect(officeApi.heartbeat('w1')).resolves.toMatchObject({ status: 'available' });
});
