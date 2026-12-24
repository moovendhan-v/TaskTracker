import { describe, expect, it } from 'vitest';
import { MAX_AUTO_WORKERS, workerCount } from './cluster.js';

describe('workerCount', () => {
  it('uses the number given', () => {
    expect(workerCount(1, 16)).toBe(1);
    expect(workerCount(3, 2)).toBe(3);
  });

  it('runs one per core for auto, capped so database pools stay small', () => {
    expect(workerCount('auto', 4)).toBe(4);
    expect(workerCount('auto', 64)).toBe(MAX_AUTO_WORKERS);
    expect(workerCount('auto', 0)).toBe(1);
  });
});
