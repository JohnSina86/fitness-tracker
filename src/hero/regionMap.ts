import type { MuscleKey, Sex } from '@/domain/types';

/**
 * Region → renderable contract. The 3D body and the 2D map both consume this,
 * so a muscle key resolves to the same visual region everywhere.
 *
 * Coordinates: metres, Y up, body faces +Z, origin between the feet. A region
 * is one or more capsule/ellipsoid parts; `mirror` duplicates the part across
 * X for bilateral muscles. A future GLB can replace `parts` with mesh names
 * while keeping the keys and the `side` semantics.
 */
export type Side = 'front' | 'back' | 'both';

export interface Part {
  /** Centre position [x, y, z] (x ≥ 0 when mirrored). */
  pos: [number, number, number];
  /** Ellipsoid radii [x, y, z]. */
  radii: [number, number, number];
  mirror?: boolean;
  /** Rotation about Z in radians (for limbs). */
  tiltZ?: number;
}

export interface Region {
  key: MuscleKey;
  side: Side;
  parts: Part[];
}

/** Non-muscle structure, drawn dim. */
export interface Frame {
  parts: Part[];
}

interface Proportions {
  shoulder: number;
  hip: number;
  chestDepth: number;
  thigh: number;
  arm: number;
  waist: number;
}

const PROPORTIONS: Record<Sex, Proportions> = {
  M: { shoulder: 0.23, hip: 0.17, chestDepth: 0.13, thigh: 0.085, arm: 0.052, waist: 0.15 },
  F: { shoulder: 0.19, hip: 0.19, chestDepth: 0.12, thigh: 0.085, arm: 0.046, waist: 0.13 },
};

export function buildBody(sex: Sex): { regions: Region[]; frame: Frame } {
  const p = PROPORTIONS[sex];
  const shoulderY = 1.42;
  const hipY = 0.92;
  const kneeY = 0.5;

  const regions: Region[] = [
    { key: 'chest', side: 'front', parts: [{ pos: [0.075, 1.3, 0.09], radii: [0.075, 0.07, 0.05], mirror: true }] },
    { key: 'abs', side: 'front', parts: [{ pos: [0, 1.1, 0.085], radii: [0.065, 0.13, 0.035] }] },
    { key: 'obliques', side: 'both', parts: [{ pos: [p.waist * 0.75, 1.1, 0.03], radii: [0.03, 0.12, 0.07], mirror: true }] },
    { key: 'delts_front', side: 'front', parts: [{ pos: [p.shoulder, shoulderY - 0.02, 0.045], radii: [0.045, 0.045, 0.035], mirror: true }] },
    { key: 'delts_side', side: 'both', parts: [{ pos: [p.shoulder + 0.035, shoulderY, 0], radii: [0.04, 0.05, 0.045], mirror: true }] },
    { key: 'delts_rear', side: 'back', parts: [{ pos: [p.shoulder, shoulderY - 0.02, -0.045], radii: [0.045, 0.045, 0.035], mirror: true }] },
    { key: 'biceps', side: 'front', parts: [{ pos: [p.shoulder + 0.05, 1.24, 0.03], radii: [p.arm * 0.8, 0.12, p.arm * 0.7], mirror: true, tiltZ: -0.12 }] },
    { key: 'triceps', side: 'back', parts: [{ pos: [p.shoulder + 0.05, 1.24, -0.03], radii: [p.arm * 0.8, 0.12, p.arm * 0.7], mirror: true, tiltZ: -0.12 }] },
    { key: 'forearms', side: 'both', parts: [{ pos: [p.shoulder + 0.095, 0.98, 0.01], radii: [p.arm * 0.7, 0.13, p.arm * 0.7], mirror: true, tiltZ: -0.18 }] },
    { key: 'traps', side: 'back', parts: [{ pos: [0.07, 1.44, -0.04], radii: [0.09, 0.05, 0.04], mirror: true }] },
    { key: 'lats', side: 'back', parts: [{ pos: [0.1, 1.2, -0.07], radii: [0.08, 0.14, 0.04], mirror: true }] },
    { key: 'lower_back', side: 'back', parts: [{ pos: [0, 1.02, -0.07], radii: [0.08, 0.1, 0.035] }] },
    { key: 'glutes', side: 'back', parts: [{ pos: [0.085, hipY - 0.04, -0.09], radii: [0.085, 0.085, 0.06], mirror: true }] },
    { key: 'quads', side: 'front', parts: [{ pos: [0.1, 0.7, 0.06], radii: [p.thigh, 0.22, p.thigh * 0.75], mirror: true }] },
    { key: 'hamstrings', side: 'back', parts: [{ pos: [0.1, 0.7, -0.05], radii: [p.thigh, 0.21, p.thigh * 0.7], mirror: true }] },
    { key: 'adductors', side: 'front', parts: [{ pos: [0.045, 0.72, 0.01], radii: [0.045, 0.17, 0.05], mirror: true }] },
    { key: 'calves', side: 'back', parts: [{ pos: [0.1, 0.3, -0.03], radii: [0.055, 0.16, 0.055], mirror: true }] },
  ];

  const frame: Frame = {
    parts: [
      { pos: [0, 1.62, 0], radii: [0.1, 0.12, 0.11] }, // head
      { pos: [0, 1.48, 0], radii: [0.05, 0.06, 0.05] }, // neck
      { pos: [0, 1.2, 0], radii: [p.waist + 0.04, 0.26, p.chestDepth] }, // torso core
      { pos: [0, hipY, 0], radii: [p.hip, 0.08, 0.1] }, // pelvis
      { pos: [0.1, kneeY, 0], radii: [0.06, 0.06, 0.06], mirror: true }, // knees
      { pos: [0.1, 0.06, 0.03], radii: [0.05, 0.03, 0.11], mirror: true }, // feet
      { pos: [p.shoulder + 0.13, 0.82, 0.01], radii: [0.035, 0.05, 0.03], mirror: true }, // hands
    ],
  };

  return { regions, frame };
}

export const REGION_KEYS: readonly MuscleKey[] = buildBody('M').regions.map((r) => r.key);
