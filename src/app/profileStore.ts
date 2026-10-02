import { create } from 'zustand';
import { profileRepo, type Profile, type ProfilePatch } from '@/db/repos/profile';
import type { Db } from '@/db/types';
import { applyLanguage } from '@/i18n';

/**
 * UI cache of the single profile row. SQLite is the source of truth; every
 * write goes through the repo and then refreshes this cache.
 */
interface ProfileState {
  loaded: boolean;
  profile: Profile | null;
  load(db: Db): Promise<void>;
  set(profile: Profile): void;
  update(db: Db, patch: ProfilePatch): Promise<Profile>;
}

function applySideEffects(p: Profile | null) {
  if (!p) return;
  applyLanguage(p.language);
  document.documentElement.classList.toggle('reduced-motion', p.reducedMotion);
}

export const useProfileStore = create<ProfileState>((set) => ({
  loaded: false,
  profile: null,
  async load(db) {
    const profile = await profileRepo.get(db);
    applySideEffects(profile);
    set({ loaded: true, profile });
  },
  set(profile) {
    applySideEffects(profile);
    set({ loaded: true, profile });
  },
  async update(db, patch) {
    const profile = await profileRepo.update(db, patch);
    applySideEffects(profile);
    set({ profile });
    return profile;
  },
}));

export const useProfile = (): Profile => {
  const p = useProfileStore((s) => s.profile);
  if (!p) throw new Error('Profile required');
  return p;
};
