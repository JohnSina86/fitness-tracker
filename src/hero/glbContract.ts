import { MUSCLE_KEYS, type MuscleKey, type Sex } from '@/domain/types';

/**
 * Naming contract of the bundled body models (`public/models/{male,female}.glb`,
 * built by `tools/build_body.py` in Blender): one `body_shell` mesh plus one
 * mesh per muscle key, bilateral muscles split as `<key>_L` / `<key>_R`.
 * Metres, Y up, facing +Z, origin on the floor between the feet.
 */
export const GLB_SHELL_NAME = 'body_shell';

const KEYS: ReadonlySet<string> = new Set(MUSCLE_KEYS);

/** The muscle key a mesh name stands for, or null for anything else (the shell, helpers). */
export function muscleKeyOfMeshName(name: string): MuscleKey | null {
  const base = name.replace(/_(L|R)$/, '');
  return KEYS.has(base) ? (base as MuscleKey) : null;
}

export function bodyModelUrl(sex: Sex): string {
  return `${import.meta.env.BASE_URL}models/${sex === 'M' ? 'male' : 'female'}.glb`;
}
