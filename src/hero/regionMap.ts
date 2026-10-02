import type { MuscleKey, Sex } from '@/domain/types';

/**
 * Region → renderable contract. The 3D body (and its procedural fallback) consume this,
 * so a muscle key resolves to the same visual region everywhere.
 *
 * Coordinates: metres, Y up, body faces +Z, origin between the feet. A region
 * is one or more ellipsoid parts; `mirror` duplicates the part across X for
 * bilateral muscles. The frame (non-muscle structure) is a connected figure of
 * capsules — head, neck, torso, pelvis, limbs — so the body has a continuous
 * silhouette instead of reading as a cluster of separate balls. A future GLB
 * can replace `parts` with mesh names while keeping the keys and the `side`
 * semantics.
 */
export type Side = 'front' | 'back' | 'both';

export interface Part {
  /** Centre position [x, y, z] (x ≥ 0 when mirrored). */
  pos: [number, number, number];
  /**
   * Half-extents [x, y, z]. For an ellipsoid these are its radii; for a capsule
   * `x` is the capsule radius, `y` the half-height including the caps and `z`
   * the depth half-extent (the capsule is squashed to it).
   */
  radii: [number, number, number];
  shape?: 'ellipsoid' | 'capsule';
  mirror?: boolean;
  /** Rotation about Z in radians (for limbs). */
  tiltZ?: number;
}

export interface Region {
  key: MuscleKey;
  side: Side;
  parts: Part[];
}

/** Non-muscle structure, drawn as a dim occluding shell. */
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
  const hipY = 0.94;
  const armX = p.shoulder + 0.05;

  const regions: Region[] = [
    { key: 'chest', side: 'front', parts: [{ pos: [0.075, 1.3, 0.1], radii: [0.075, 0.07, 0.045], mirror: true }] },
    { key: 'abs', side: 'front', parts: [{ pos: [0, 1.1, 0.1], radii: [0.065, 0.13, 0.03] }] },
    { key: 'obliques', side: 'both', parts: [{ pos: [p.waist * 0.8, 1.1, 0.03], radii: [0.03, 0.12, 0.08], mirror: true }] },
    { key: 'delts_front', side: 'front', parts: [{ pos: [p.shoulder, shoulderY - 0.02, 0.05], radii: [0.045, 0.045, 0.035], mirror: true }] },
    { key: 'delts_side', side: 'both', parts: [{ pos: [p.shoulder + 0.04, shoulderY, 0], radii: [0.04, 0.05, 0.05], mirror: true }] },
    { key: 'delts_rear', side: 'back', parts: [{ pos: [p.shoulder, shoulderY - 0.02, -0.05], radii: [0.045, 0.045, 0.035], mirror: true }] },
    { key: 'biceps', side: 'front', parts: [{ pos: [armX, 1.25, 0.035], radii: [p.arm * 0.8, 0.11, p.arm * 0.6], mirror: true, tiltZ: -0.14 }] },
    { key: 'triceps', side: 'back', parts: [{ pos: [armX, 1.25, -0.035], radii: [p.arm * 0.8, 0.11, p.arm * 0.6], mirror: true, tiltZ: -0.14 }] },
    { key: 'forearms', side: 'both', parts: [{ pos: [p.shoulder + 0.1, 0.98, 0.01], radii: [p.arm * 0.75, 0.13, p.arm * 0.75], mirror: true, tiltZ: -0.16 }] },
    { key: 'traps', side: 'back', parts: [{ pos: [0.07, 1.44, -0.05], radii: [0.09, 0.05, 0.035], mirror: true }] },
    { key: 'lats', side: 'back', parts: [{ pos: [0.1, 1.2, -0.085], radii: [0.08, 0.14, 0.035], mirror: true }] },
    { key: 'lower_back', side: 'back', parts: [{ pos: [0, 1.02, -0.085], radii: [0.08, 0.1, 0.03], mirror: true }] },
    { key: 'glutes', side: 'back', parts: [{ pos: [0.085, hipY - 0.05, -0.1], radii: [0.085, 0.085, 0.05], mirror: true }] },
    { key: 'quads', side: 'front', parts: [{ pos: [0.1, 0.7, 0.07], radii: [p.thigh, 0.22, p.thigh * 0.7], mirror: true }] },
    { key: 'hamstrings', side: 'back', parts: [{ pos: [0.1, 0.7, -0.065], radii: [p.thigh, 0.21, p.thigh * 0.65], mirror: true }] },
    { key: 'adductors', side: 'front', parts: [{ pos: [0.045, 0.72, 0.02], radii: [0.045, 0.17, 0.05], mirror: true }] },
    { key: 'calves', side: 'back', parts: [{ pos: [0.1, 0.3, -0.045], radii: [0.055, 0.16, 0.05], mirror: true }] },
  ];

  const frame: Frame = {
    parts: [
      { pos: [0, 1.63, 0], radii: [0.095, 0.115, 0.1] }, // head
      { pos: [0, 1.5, 0], radii: [0.045, 0.07, 0.045], shape: 'capsule' }, // neck
      { pos: [0, 1.19, 0], radii: [p.waist + 0.03, 0.26, p.chestDepth], shape: 'capsule' }, // torso: shoulders → hips
      { pos: [0, hipY, 0], radii: [p.hip, 0.09, 0.1] }, // pelvis
      { pos: [p.shoulder + 0.015, shoulderY - 0.01, 0], radii: [0.05, 0.05, 0.05], mirror: true }, // shoulder joint
      { pos: [armX - 0.01, 1.25, 0], radii: [p.arm, 0.17, p.arm], shape: 'capsule', mirror: true, tiltZ: -0.14 }, // upper arm
      { pos: [p.shoulder + 0.1, 0.98, 0.01], radii: [p.arm * 0.85, 0.16, p.arm * 0.85], shape: 'capsule', mirror: true, tiltZ: -0.16 }, // forearm
      { pos: [p.shoulder + 0.14, 0.8, 0.02], radii: [0.035, 0.055, 0.025], mirror: true, tiltZ: -0.16 }, // hand
      { pos: [0.1, 0.72, 0], radii: [p.thigh + 0.01, 0.25, p.thigh + 0.01], shape: 'capsule', mirror: true }, // thigh
      { pos: [0.1, 0.3, 0], radii: [0.05, 0.23, 0.055], shape: 'capsule', mirror: true }, // shin
      { pos: [0.1, 0.05, 0.04], radii: [0.05, 0.035, 0.11], mirror: true }, // foot
    ],
  };

  return { regions, frame };
}

export const REGION_KEYS: readonly MuscleKey[] = buildBody('M').regions.map((r) => r.key);
