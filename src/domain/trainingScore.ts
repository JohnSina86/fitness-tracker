import { clamp, insufficient, type Component } from './types';

/**
 * Training Score = round(b·S + (1−b)·C), clamped to 0–100.
 * A labelled, user-weighted composite; it is only computed when every
 * component with positive weight is available.
 */
export function trainingScore(strength: Component, cardio: Component, bias: number): Component {
  if (!Number.isFinite(bias) || bias < 0 || bias > 1) throw new RangeError(`bias must be 0..1, got ${bias}`);

  const reasons: string[] = [];
  if (bias > 0 && strength.status !== 'available') reasons.push(...strength.reasons.map((r) => `strength:${r}`));
  if (bias < 1 && cardio.status !== 'available') reasons.push(...cardio.reasons.map((r) => `cardio:${r}`));
  if (reasons.length) return insufficient(...reasons);

  const s = strength.status === 'available' ? strength.value : 0;
  const c = cardio.status === 'available' ? cardio.value : 0;
  const coverage =
    bias * (strength.status === 'available' ? strength.coverage : 1) +
    (1 - bias) * (cardio.status === 'available' ? cardio.coverage : 1);

  return { status: 'available', value: clamp(Math.round(bias * s + (1 - bias) * c), 0, 100), coverage };
}
