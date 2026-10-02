import { useId, type ReactNode } from 'react';
import { toPersianDigits } from '@/domain/numberInput';
import type { Language } from '@/domain/types';
import { NumberField } from './NumberField';

interface Props {
  label: ReactNode;
  value: number | null;
  onChange: (v: number | null) => void;
  lang: Language;
  step: number;
  min: number;
  max: number;
  unit?: string;
  hint?: ReactNode;
  decimals?: number;
  /** Value used when stepping from empty. */
  start?: number;
}

/** −/+ buttons around a free-entry number field. Steps snap to `step`. */
export function StepperField({ label, value, onChange, lang, step, min, max, unit, hint, decimals = 1, start }: Props) {
  const id = useId();
  const base = value ?? start ?? min;
  const bump = (dir: 1 | -1) => {
    const next = Math.round((base + dir * step) / step) * step;
    onChange(Math.min(max, Math.max(min, Math.round(next * 1000) / 1000)));
  };
  const stepLabel = lang === 'fa' ? toPersianDigits(String(step)) : String(step);
  return (
    <div className="stepper">
      <NumberField label={label} value={value} onChange={onChange} lang={lang} unit={unit} hint={hint} step={step} min={min} max={max} decimals={decimals} />
      <div className="row" role="group" aria-labelledby={id}>
        <span id={id} className="sr-only">{label}</span>
        <button type="button" className="cyber-btn ghost" onClick={() => bump(-1)} aria-label={`−${stepLabel}${unit ? ' ' + unit : ''}`}>
          −{stepLabel}
        </button>
        <button type="button" className="cyber-btn ghost" onClick={() => bump(1)} aria-label={`+${stepLabel}${unit ? ' ' + unit : ''}`}>
          +{stepLabel}
        </button>
      </div>
    </div>
  );
}
