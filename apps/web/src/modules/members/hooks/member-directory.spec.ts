import { describe, expect, it } from 'vitest';
import { memberDirectory } from './member-directory';

describe('member directory', () => {
  it('shares an index across rows and isolates different query results', () => {
    const members = [{ userId: 'a', name: 'Ada' }];
    const directory = memberDirectory(members);
    expect(memberDirectory(members)).toBe(directory);
    expect(directory.get('a')).toBe(members[0]);
    expect(memberDirectory([{ userId: 'a', name: 'Grace' }]).nameOf('a')).toBe('Grace');
    expect(directory.nameOf('a')).toBe('Ada');
  });

  it('distinguishes an unassigned task from a departed member', () => {
    expect(memberDirectory().nameOf(null)).toBeNull();
    expect(memberDirectory([]).nameOf('gone')).toBe('Former member');
  });
});
