import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AssigneePicker } from './assignee-picker';

const readName = vi.fn(() => 'Grace');
vi.mock('@/modules/members', () => ({
  useMemberDirectory: () => ({
    members: [{ userId: 'g', get name() { return readName(); } }],
    get: () => undefined,
  }),
}));

it('defers option creation until the picker opens and supports keyboard selection', async () => {
  const onChange = vi.fn();
  render(<AssigneePicker workspaceId="w" onChange={onChange} />);
  expect(readName).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Assign' }), { key: 'Enter' });
  const option = await screen.findByRole('menuitem', { name: /Grace/ });
  fireEvent.keyDown(option, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('g');
});
