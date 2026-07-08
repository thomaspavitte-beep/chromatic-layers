import { describe, expect, it } from 'vitest';
import { cleanupIslands, separate, smoothAssignment } from '@pipeline';
import type { QuantizeResult, PaletteColor } from '@pipeline';

function fakePalette(n: number): PaletteColor[] {
  return Array.from({ length: n }, (_, i) => ({
    oklab: { L: i / n, a: 0, b: 0 },
    rgb: { r: 0, g: 0, b: 0 },
    hex: '#000000',
    coverage: 1 / n,
  }));
}

function makeResult(rows: number[][], k: number): QuantizeResult {
  const height = rows.length;
  const width = rows[0]!.length;
  return {
    palette: fakePalette(k),
    assignment: Uint8Array.from(rows.flat()),
    width,
    height,
  };
}

describe('cleanupIslands', () => {
  it('reassigns a sub-threshold island to its surrounding colour', () => {
    const rows = [
      [0, 0, 0, 0, 0],
      [0, 0, 1, 0, 0],
      [0, 1, 1, 0, 0],
      [0, 0, 0, 0, 0],
    ];
    const assignment = Uint8Array.from(rows.flat());
    cleanupIslands(assignment, 5, 4, 4);
    expect([...assignment]).toEqual(new Array(20).fill(0));
  });

  it('keeps islands at or above the threshold', () => {
    const rows = [
      [0, 0, 0, 0, 0],
      [0, 1, 1, 0, 0],
      [0, 1, 1, 0, 0],
      [0, 0, 0, 0, 0],
    ];
    const assignment = Uint8Array.from(rows.flat());
    const before = [...assignment];
    cleanupIslands(assignment, 5, 4, 4);
    expect([...assignment]).toEqual(before);
  });

  it('votes for the most common neighbouring colour', () => {
    // Island of 2s bordered by three 1s (left/top/bottom) and one 0 (right).
    const rows = [
      [1, 1, 1, 1, 1],
      [1, 1, 2, 0, 0],
      [1, 1, 1, 0, 0],
      [1, 1, 1, 0, 0],
    ];
    const assignment = Uint8Array.from(rows.flat());
    cleanupIslands(assignment, 5, 4, 2);
    expect(assignment[7]).toBe(1);
  });
});

describe('smoothAssignment', () => {
  it('flips isolated pixels to the surrounding majority', () => {
    const rows = [
      [0, 0, 0],
      [0, 1, 0],
      [0, 0, 0],
    ];
    const assignment = Uint8Array.from(rows.flat());
    smoothAssignment(assignment, 3, 3, 1);
    expect([...assignment]).toEqual(new Array(9).fill(0));
  });

  it('preserves the partition (every pixel keeps a valid palette index)', () => {
    const rows = [
      [0, 0, 1, 1],
      [0, 2, 1, 1],
      [2, 2, 2, 1],
      [2, 2, 2, 2],
    ];
    const assignment = Uint8Array.from(rows.flat());
    smoothAssignment(assignment, 4, 4, 1);
    for (const v of assignment) expect([0, 1, 2]).toContain(v);
  });

  it('erodes a one-pixel protrusion into a flat edge', () => {
    const rows = [
      [0, 0, 0, 0, 0],
      [0, 0, 1, 0, 0],
      [1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1],
    ];
    const assignment = Uint8Array.from(rows.flat());
    smoothAssignment(assignment, 5, 4, 1);
    // The protruding 1 at (2,1) is outvoted 5:4 by the surrounding 0s.
    expect(assignment[1 * 5 + 2]).toBe(0);
  });

  it('radius 0 is the identity', () => {
    const assignment = Uint8Array.from([0, 1, 2, 1]);
    const before = [...assignment];
    smoothAssignment(assignment, 2, 2, 0);
    expect([...assignment]).toEqual(before);
  });
});

describe('separate', () => {
  it('produces masks that partition the image', () => {
    const result = makeResult(
      [
        [0, 0, 1, 1],
        [0, 2, 2, 1],
        [0, 2, 2, 1],
        [3, 3, 3, 3],
      ],
      4,
    );
    const masks = separate(result, { minIslandPixels: 1 });
    expect(masks).toHaveLength(4);
    for (let i = 0; i < 16; i++) {
      const owners = masks.filter((m) => m.mask[i] === 1);
      expect(owners).toHaveLength(1);
    }
    expect(masks.map((m) => m.pixelCount).reduce((a, b) => a + b, 0)).toBe(16);
  });

  it('still partitions after island cleanup', () => {
    const result = makeResult(
      [
        [0, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 0, 2],
        [2, 2, 2, 2],
      ],
      3,
    );
    const masks = separate(result, { minIslandPixels: 2 });
    for (let i = 0; i < 16; i++) {
      expect(masks.filter((m) => m.mask[i] === 1)).toHaveLength(1);
    }
    // The lone `1` pixel was absorbed; its layer is now empty.
    expect(masks[1]!.pixelCount).toBe(0);
  });
});
