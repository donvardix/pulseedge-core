import { describe, expect, it } from 'vitest';
import { calcInsertChunkSize, chunkArray, IN_ARRAY_CHUNK_SIZE } from './chunk';

describe('D1 chunking helpers', () => {
  it('calculates safe chunk sizes staying within the 100-parameter D1 limit', () => {
    expect(IN_ARRAY_CHUNK_SIZE).toBe(80);
    // sessions has 22 columns -> floor(85 / 22) = 3 -> 3 * 22 = 66 <= 85
    const sessionsChunk = calcInsertChunkSize(22);
    expect(sessionsChunk).toBe(3);
    expect(sessionsChunk * 22).toBeLessThanOrEqual(85);

    // events has 9 columns -> floor(85 / 9) = 9 -> 9 * 9 = 81 <= 85
    const eventsChunk = calcInsertChunkSize(9);
    expect(eventsChunk).toBe(9);
    expect(eventsChunk * 9).toBeLessThanOrEqual(85);

    // Extremely wide table still returns at least 1
    expect(calcInsertChunkSize(95)).toBe(1);
  });

  it('splits arrays into chunks of the requested size', () => {
    expect(chunkArray([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkArray([], 5)).toEqual([]);
  });
});
