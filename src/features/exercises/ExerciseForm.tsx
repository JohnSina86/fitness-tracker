import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/app/components/NumberField';
import { Segmented } from '@/app/components/Segmented';
import type { Exercise, ExerciseInput, ExerciseMuscle } from '@/db/repos/exercise';
import { POLICY } from '@/domain/policy';
import { BENCHMARKS, MUSCLE_KEYS, type Benchmark, type Equipment, type ExerciseType, type Language, type MuscleKey, type TrackingMode } from '@/domain/types';

interface Props {
  lang: Language;
  initial?: Exercise | null;
  /** Pre-fills the name when creating from a search query. */
  initialName?: string;
  onSubmit: (input: ExerciseInput) => Promise<void>;
  onCancel: () => void;
  error?: string | null;
}

const MODES: TrackingMode[] = ['weighted', 'per_hand', 'bodyweight', 'assisted', 'hold'];
const EQUIPMENT: Equipment[] = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'other'];

/** Create / edit an exercise. Validation errors come back from the repo as codes. */
export function ExerciseForm({ lang, initial, initialName, onSubmit, onCancel, error }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.name ?? initialName ?? '');
  const [type, setType] = useState<ExerciseType>(initial?.type ?? 'resistance');
  const [mode, setMode] = useState<TrackingMode>(initial?.trackingMode ?? 'weighted');
  const [equipment, setEquipment] = useState<Equipment>(initial?.equipment ?? 'barbell');
  const [incrementKg, setIncrementKg] = useState<number | null>(initial?.incrementKg ?? null);
  const [repMin, setRepMin] = useState<number | null>(initial?.repMin ?? POLICY.progression.defaultRepMin);
  const [repMax, setRepMax] = useState<number | null>(initial?.repMax ?? POLICY.progression.defaultRepMax);
  const [benchmark, setBenchmark] = useState<Benchmark | 'none'>(initial?.benchmark ?? 'none');
  const [muscles, setMuscles] = useState<ExerciseMuscle[]>(initial?.muscles ?? []);
  const [saving, setSaving] = useState(false);

  const isCardio = type === 'cardio';
  const canBenchmark = equipment === 'barbell' && mode === 'weighted' && !isCardio;

  const roleOf = (m: MuscleKey) => muscles.find((x) => x.muscle === m)?.role ?? null;
  const cycle = (m: MuscleKey) => {
    const r = roleOf(m);
    const next: ExerciseMuscle['role'] | null = r === null ? 'primary' : r === 'primary' ? 'secondary' : null;
    setMuscles((list) => [...list.filter((x) => x.muscle !== m), ...(next ? [{ muscle: m, role: next }] : [])]);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSubmit({
        name,
        type,
        trackingMode: isCardio ? 'cardio' : mode,
        equipment: isCardio ? 'other' : equipment,
        ...(incrementKg !== null ? { incrementKg } : {}),
        ...(repMin !== null ? { repMin } : {}),
        ...(repMax !== null ? { repMax } : {}),
        benchmark: canBenchmark && benchmark !== 'none' ? benchmark : null,
        muscles: isCardio ? [] : muscles,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="ex-name">{t('exercise.name')}</label>
        <input id="ex-name" className="cyber-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
      </div>

      <Segmented<ExerciseType>
        label={t('exercise.type')}
        value={type}
        onChange={setType}
        options={[
          { value: 'resistance', label: t('exercise.types.resistance') },
          { value: 'cardio', label: t('exercise.types.cardio') },
        ]}
      />

      {!isCardio && (
        <>
          <Segmented<TrackingMode> label={t('exercise.mode')} value={mode} onChange={setMode} hint={t(`exercise.modeHint.${mode}`)} options={MODES.map((m) => ({ value: m, label: t(`exercise.modes.${m}`) }))} />
          <Segmented<Equipment> label={t('exercise.equipment')} value={equipment} onChange={setEquipment} options={EQUIPMENT.map((m) => ({ value: m, label: t(`exercise.equipments.${m}`) }))} />
          <div className="row">
            <NumberField label={t('exercise.increment')} unit={t('common.kg')} lang={lang} value={incrementKg} onChange={setIncrementKg} step={0.5} min={0} max={1000} decimals={2} hint={t('exercise.incrementHint', { kg: POLICY.equipmentIncrementKg[equipment] })} />
          </div>
          {mode !== 'hold' && (
            <div className="row">
              <NumberField label={t('exercise.repMin')} lang={lang} value={repMin} onChange={setRepMin} step={1} min={1} max={1000} decimals={0} />
              <NumberField label={t('exercise.repMax')} lang={lang} value={repMax} onChange={setRepMax} step={1} min={1} max={1000} decimals={0} />
            </div>
          )}
          {canBenchmark && (
            <Segmented<Benchmark | 'none'>
              label={t('exercise.benchmark')}
              value={benchmark}
              onChange={setBenchmark}
              hint={t('exercise.benchmarkHint')}
              options={[{ value: 'none', label: t('exercise.benchmarks.none') }, ...BENCHMARKS.map((b) => ({ value: b, label: t(`exercise.benchmarks.${b}`) }))]}
            />
          )}
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend><label>{t('exercise.muscles')}</label></legend>
            <span className="hint">{t('exercise.musclesHint')}</span>
            <div className="seg muscles">
              {MUSCLE_KEYS.map((m) => {
                const r = roleOf(m);
                return (
                  <button key={m} type="button" className={`chip ${r ?? ''}`} aria-pressed={r !== null} onClick={() => cycle(m)}>
                    {t(`muscles.${m}`)}
                    {r && <small> · {t(`exercise.roles.${r}`)}</small>}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </>
      )}

      {error && <p className="error" role="alert">{t(`exercise.errors.${error}`, { defaultValue: error })}</p>}

      <div className="row">
        <button type="submit" className="cyber-btn" disabled={saving}>{initial ? t('common.save') : t('exercise.create')}</button>
        <button type="button" className="cyber-btn ghost" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}
