import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MUSCLE_KEYS } from '@/domain/types';
import { GLB_SHELL_NAME, muscleKeyOfMeshName } from './glbContract';

/**
 * The bundled body models must honour the naming contract the hero relies on:
 * one `body_shell` plus every muscle key (bilateral ones as `_L`/`_R`), Y-up,
 * life-size, under the triangle budget. Parsed straight from the GLB's JSON
 * chunk so the test needs no WebGL.
 */
function readGlb(path: string) {
  const buf = readFileSync(path);
  expect(buf.readUInt32LE(0)).toBe(0x46546c67); // 'glTF'
  const jsonLength = buf.readUInt32LE(12);
  const g = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8')) as {
    nodes: Array<{ name?: string; mesh?: number }>;
    meshes: Array<{ name?: string; primitives: Array<{ indices?: number; attributes: { POSITION: number } }> }>;
    accessors: Array<{ count: number; min?: number[]; max?: number[] }>;
  };
  let triangles = 0;
  let maxY = -Infinity;
  const names: string[] = [];
  for (const n of g.nodes) {
    if (n.mesh === undefined) continue;
    const m = g.meshes[n.mesh]!;
    names.push(n.name ?? m.name ?? '');
    for (const p of m.primitives) {
      triangles += Math.floor((p.indices !== undefined ? g.accessors[p.indices]!.count : g.accessors[p.attributes.POSITION]!.count) / 3);
      maxY = Math.max(maxY, g.accessors[p.attributes.POSITION]!.max?.[1] ?? -Infinity);
    }
  }
  return { names, triangles, maxY };
}

describe('body GLB contract', () => {
  for (const [file, height] of [['male', 1.75], ['female', 1.65]] as const) {
    it(`${file}.glb has the shell, every muscle, life size and a sane budget`, () => {
      const { names, triangles, maxY } = readGlb(`public/models/${file}.glb`);
      expect(names).toContain(GLB_SHELL_NAME);
      const keys = new Set(names.filter((n) => n !== GLB_SHELL_NAME).map((n) => muscleKeyOfMeshName(n)));
      expect([...keys].sort()).toEqual([...MUSCLE_KEYS].sort());
      expect(names.filter((n) => muscleKeyOfMeshName(n) === null && n !== GLB_SHELL_NAME)).toEqual([]);
      expect(triangles).toBeLessThan(30_000);
      expect(maxY).toBeCloseTo(height, 1);
    });
  }
});
