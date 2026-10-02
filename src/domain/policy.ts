import type { Benchmark, Equipment, Sex } from './types';

/**
 * Every tunable number in the scoring and suggestion logic lives here.
 * Bump CALC_VERSION whenever a change here would alter a stored report;
 * reports computed under a different version are shown as non-comparable.
 */
export const CALC_VERSION = 1;

export const POLICY = {
  e1rm: {
    /** Sets below this RPE are too far from failure to estimate from. */
    minRpe: 7,
    /** reps + RIR above this makes Epley unreliable. */
    maxEffectiveReps: 12,
  },

  /** Banister TRIMP coefficients: value = t · x · a · e^(b·x). */
  trimp: {
    M: { a: 0.64, b: 1.92 },
    F: { a: 0.86, b: 1.67 },
  } as const satisfies Record<Sex, { a: number; b: number }>,

  /** Tanaka (2001): HRmax = 208 − 0.7·age. A population estimate. */
  hrMax: { intercept: 208, slope: 0.7 },

  /**
   * "App targets": e1RM ÷ bodyweight that scores 100 for a lift.
   * These are product choices, not validated population norms.
   */
  strengthTargets: {
    M: { squat: 2.0, bench: 1.5, deadlift: 2.5, ohp: 1.0 },
    F: { squat: 1.5, bench: 1.0, deadlift: 2.0, ohp: 0.7 },
  } as const satisfies Record<Sex, Record<Benchmark, number>>,

  /** Fewer benchmark lifts than this → strength is "insufficient data". */
  minBenchmarkLifts: 2,

  bodyweight: {
    /** This many weigh-ins in the month → normal confidence; fewer → low. */
    normalConfidenceMinWeighIns: 4,
    /** With no weigh-ins in the month, use the latest within this many days before it. */
    fallbackLookbackDays: 30,
  },

  /** Mean weekly TRIMP that scores 100 on cardio load. A product choice. */
  cardioLoadTargetWeekly: 300,

  eligibility: {
    /** A week belongs to a month if at least this many of its days are in the month. */
    minInMonthDaysForWeek: 4,
    /** Every counted week needs at least this many distinct workout days. */
    minWorkoutDaysPerWeek: 2,
  },

  progression: {
    defaultRepMin: 8,
    defaultRepMax: 12,
    holdIncrementSec: 5,
    /** Reduction after missed reps: max(one increment, this fraction of load). */
    reduceFraction: 0.05,
    /** RPE assumed when a working set has none recorded. */
    assumedRpe: 8,
    rpeEasy: 7,
    rpeTopOfRangeMax: 8.5,
    rpeHard: 9.5,
  },

  equipmentIncrementKg: {
    barbell: 2.5,
    dumbbell: 2,
    machine: 5,
    cable: 2.5,
    bodyweight: 2.5,
    other: 2.5,
  } as const satisfies Record<Equipment, number>,

  bodyState: {
    windowDays: 7,
    decayDays: 3,
    secondaryWeight: 0.5,
    /** Effective sets at which a muscle reaches full brightness (fixed reference). */
    fullBrightnessSets: 10,
    minSleepNights: 4,
    minStressEntries: 4,
    sleepTargetHours: 7,
  },

  insights: { minGroupSize: 5 },

  checkin: {
    sleepStep: 0.5,
    napStep: 0.5,
    waterStep: 0.25,
    weightStep: 0.1,
    /** Hard limits: impossible values. Unusual-but-possible values ask for confirmation instead. */
    hard: { sleepMax: 24, napMax: 12, waterMax: 15, weightMin: 20, weightMax: 400 },
    confirm: { sleepAbove: 14, napAbove: 4, waterAbove: 8, weightDeltaKg: 3 },
  },
} as const;
