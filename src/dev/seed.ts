import { checkinRepo } from '@/db/repos/checkin';
import { exerciseRepo } from '@/db/repos/exercise';
import { restingHrRepo } from '@/db/repos/profile';
import { workoutRepo } from '@/db/repos/workout';
import type { Db } from '@/db/types';
import { addDays } from '@/domain/calendar';
import type { LocalDate } from '@/domain/types';

/**
 * Dev-only: `__seed(days)` from the console fills the DB with plausible
 * check-ins and workouts ending yesterday. Deterministic (seeded PRNG).
 */
export async function seed(db: Db, today: LocalDate, days = 90): Promise<string> {
  let s = 12345;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;

  const ensure = async (name: string, input: Parameters<typeof exerciseRepo.create>[1]) => (await exerciseRepo.findByName(db, name)) ?? exerciseRepo.create(db, input);
  const squat = await ensure('Back Squat', { name: 'Back Squat', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', benchmark: 'squat', repMin: 5, repMax: 8, muscles: [{ muscle: 'quads', role: 'primary' }, { muscle: 'glutes', role: 'secondary' }] });
  const bench = await ensure('Bench Press', { name: 'Bench Press', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', benchmark: 'bench', repMin: 5, repMax: 8, muscles: [{ muscle: 'chest', role: 'primary' }, { muscle: 'triceps', role: 'secondary' }, { muscle: 'delts_front', role: 'secondary' }] });
  const dead = await ensure('Deadlift', { name: 'Deadlift', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', benchmark: 'deadlift', repMin: 3, repMax: 6, muscles: [{ muscle: 'hamstrings', role: 'primary' }, { muscle: 'glutes', role: 'primary' }, { muscle: 'lower_back', role: 'secondary' }] });
  const row = await ensure('Dumbbell Row', { name: 'Dumbbell Row', type: 'resistance', trackingMode: 'per_hand', equipment: 'dumbbell', muscles: [{ muscle: 'lats', role: 'primary' }, { muscle: 'biceps', role: 'secondary' }] });
  const run = await ensure('Run', { name: 'Run', type: 'cardio', trackingMode: 'cardio', equipment: 'other', muscles: [] });

  if ((await restingHrRepo.effectiveAt(db, today)) === null) await restingHrRepo.set(db, addDays(today, -days), 58);

  let weight = 82;
  let squatLoad = 100;
  let benchLoad = 70;
  let deadLoad = 120;
  const existingDraft = await workoutRepo.getDraft(db);
  if (existingDraft) await workoutRepo.delete(db, existingDraft.id);

  for (let i = days; i >= 1; i--) {
    const date = addDays(today, -i);
    const dow = new Date(date + 'T00:00:00').getDay();
    weight += (rnd() - 0.52) * 0.4;
    const shortNight = rnd() < 0.25;
    if (rnd() < 0.9) {
      await checkinRepo.upsert(db, date, {
        sleepH: Math.round((shortNight ? 4.5 + rnd() * 1.5 : 6.5 + rnd() * 2) * 2) / 2,
        napH: rnd() < 0.2 ? 0.5 : 0,
        waterL: Math.round((1.5 + rnd() * 1.5) * 4) / 4,
        weightKg: Math.round(weight * 10) / 10,
        stress: Math.min(10, Math.max(1, Math.round((shortNight ? 6 : 3) + rnd() * 3))),
        intake: Math.min(10, Math.max(1, Math.round(5 + (rnd() - 0.5) * 3))),
      });
    }
    if (![1, 3, 5, 6].includes(dow) || rnd() < 0.1) continue;
    const w = await workoutRepo.createDraft(db, { localDate: date, tzName: 'Europe/Dublin', startedAt: new Date(date + 'T18:00:00').toISOString() });
    if (dow === 6) {
      const e = await workoutRepo.addEntry(db, w.id, run.id);
      await workoutRepo.setCardio(db, e.id, { durationMin: Math.round(25 + rnd() * 20), avgHr: rnd() < 0.85 ? Math.round(140 + rnd() * 25) : null });
    } else {
      const lifts = dow === 1 ? [[squat, squatLoad], [bench, benchLoad]] : dow === 3 ? [[dead, deadLoad], [row, 24]] : [[squat, squatLoad], [bench, benchLoad], [row, 24]];
      for (const [ex, load] of lifts as Array<[typeof squat, number]>) {
        const e = await workoutRepo.addEntry(db, w.id, ex.id);
        const sets = 3;
        for (let k = 0; k < sets; k++) {
          const reps = pick([5, 6, 6, 7, 8]);
          await workoutRepo.addSet(db, e.id, { setType: 'working', reps, loadKg: load, rpe: pick([7, 7.5, 8, 8, 8.5, 9]) });
        }
      }
      if (rnd() < 0.3) {
        squatLoad += 2.5;
        benchLoad += 2.5;
        deadLoad += 5;
      }
    }
    await workoutRepo.complete(db, w.id, new Date(date + 'T19:00:00').toISOString());
  }
  return `seeded ${days} days ending ${addDays(today, -1)}`;
}
