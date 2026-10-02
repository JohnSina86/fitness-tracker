import { Mutex } from './mutex';

/**
 * One lock for every operation that reads data and then writes derived rows
 * (report lifecycle) or replaces the whole database (import). Holding it
 * means no report run can start from pre-import rows and finish after the
 * import committed, and no import can land in the middle of a report run.
 */
export const dataLock = new Mutex();
