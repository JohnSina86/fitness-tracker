import { describe, expect, it } from 'vitest';
import { MUSCLE_KEYS } from '@/domain/types';
import { buildBody } from './regionMap';

describe('regionMap', () => {
  it('resolves every muscle key exactly once for both bodies', () => {
    for (const sex of ['M', 'F'] as const) {
      const keys = buildBody(sex).regions.map((r) => r.key);
      expect([...keys].sort()).toEqual([...MUSCLE_KEYS].sort());
      expect(new Set(keys).size).toBe(MUSCLE_KEYS.length);
    }
  });
  it('every part has positive radii and sits inside a plausible body box', () => {
    for (const sex of ['M', 'F'] as const) {
      const { regions, frame } = buildBody(sex);
      for (const part of [...regions.flatMap((r) => r.parts), ...frame.parts]) {
        expect(part.radii.every((r) => r > 0)).toBe(true);
        const [x, y, z] = part.pos;
        expect(Math.abs(x)).toBeLessThan(0.6);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(1.9);
        expect(Math.abs(z)).toBeLessThan(0.3);
      }
    }
  });
});
