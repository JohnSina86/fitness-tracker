import { useId, type ReactNode } from 'react';
import { toPersianDigits } from '@/domain/numberInput';
import type { Language } from '@/domain/types';

interface Props {
  label: ReactNode;
  value: number | null;
  onChange: (v: number | null) => void;
  lang: Language;
  min?: number;
  max?: number;
  /** Short anchor texts shown under the scale, e.g. { 1: 'far less', 5: 'normal', 10: 'far more' }. */
  anchors?: Record<number, ReactNode>;
  hint?: ReactNode;
}

/** 1–10 radio scale rendered as buttons; tapping the selected value clears it. */
export function ScaleField({ label, value, onChange, lang, min = 1, max = 10, anchors, hint }: Props) {
  const name = useId();
  const values = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend><label>{label}</label></legend>
      <div className="seg scale" role="radiogroup">
        {values.map((v) => (
          <label key={v}>
            <input
              type="radio"
              name={name}
              value={v}
              checked={value === v}
              onChange={() => onChange(v)}
              onClick={() => value === v && onChange(null)}
            />
            <span>{lang === 'fa' ? toPersianDigits(v) : v}</span>
          </label>
        ))}
      </div>
      {anchors && (
        <div className="row anchors">
          {Object.entries(anchors).map(([k, text]) => (
            <span key={k} className="hint">
              {lang === 'fa' ? toPersianDigits(k) : k} = {text}
            </span>
          ))}
        </div>
      )}
      {hint && <span className="hint">{hint}</span>}
    </fieldset>
  );
}
