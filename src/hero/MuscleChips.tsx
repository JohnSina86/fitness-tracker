import { useTranslation } from 'react-i18next';
import { MUSCLE_KEYS, type MuscleKey } from '@/domain/types';
import type { BodyVisualState } from './Body3D';

interface Props {
  state: BodyVisualState;
  selected: MuscleKey | null;
  onSelect: (key: MuscleKey | null) => void;
}

/**
 * The body model's muscles as tappable chips: the fallback when the 3D view
 * cannot run (no WebGL 2, lost context, persistent frame drops). Same keys and
 * glow values as the model, so the HUD line below reads the same either way.
 */
export function MuscleChips({ state, selected, onSelect }: Props) {
  const { t } = useTranslation();
  return (
    <div className="seg muscles" role="group" aria-label={t('hero.tapHint')}>
      {MUSCLE_KEYS.map((k) => {
        const glow = state.glow[k];
        const cls = selected === k ? 'primary' : glow > 0 ? 'secondary' : '';
        return (
          <button key={k} type="button" className={`chip ${cls}`} aria-pressed={selected === k} onClick={() => onSelect(selected === k ? null : k)}>
            {t(`muscles.${k}`)}
            {glow > 0 && <small> {Math.round(glow * 100)}%</small>}
          </button>
        );
      })}
    </div>
  );
}
