import type { Migration } from '../types';
import { initial } from './001_initial';

/** Ordered, append-only. Never edit a shipped migration; add a new one. */
export const MIGRATIONS: readonly Migration[] = [initial];
