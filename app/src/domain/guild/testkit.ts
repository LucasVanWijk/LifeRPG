// For tests only: a guild with the Tank, the Healer and the DPS a founder chooses between, all three hired.
import { found, starters, type Founding } from './engine';
import { nextId } from './util';
import type { Guild } from './types';

export function foundTrio(f: Founding, now: number): Guild {
  const g = found(f, now);
  const [, healer, dps] = starters(f.seed);
  for (const a of [healer, dps]) g.adventurers.push({ ...a, id: nextId(g, 'a') });
  return g;
}
