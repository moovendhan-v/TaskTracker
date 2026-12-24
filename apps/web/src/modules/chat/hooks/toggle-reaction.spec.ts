import { describe, expect, it } from 'vitest';
import { toggleReaction } from './use-chat';

describe('toggleReaction', () => {
  it('adds a new reaction as yours', () => {
    expect(toggleReaction([], '👍', 'Ada')).toEqual([{ emoji: '👍', count: 1, mine: true, names: ['Ada'] }]);
  });

  it('joins someone else’s reaction, and leaves it again', () => {
    const theirs = [{ emoji: '👍', count: 1, mine: false, names: ['Grace'] }];
    const joined = toggleReaction(theirs, '👍', 'Ada');
    expect(joined).toEqual([{ emoji: '👍', count: 2, mine: true, names: ['Grace', 'Ada'] }]);
    expect(toggleReaction(joined, '👍', 'Ada')).toEqual(theirs);
  });

  it('drops a reaction when yours was the only one', () => {
    expect(toggleReaction([{ emoji: '🎉', count: 1, mine: true, names: ['Ada'] }], '🎉', 'Ada')).toEqual([]);
  });
});
