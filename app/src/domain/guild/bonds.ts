// Friends and rivals. People who have been out together a few times take to each other, or don't.
import { BOND } from './content';
import { rngFor } from './rng';
import { byId, log } from './util';
import type { Adventurer, Guild } from './types';

export type Bond = 'friend' | 'rival';
export const bondOf = (a: Adventurer, id: string): Bond | undefined => a.bonds?.[id];
export const withBond = (a: Adventurer, kind: Bond) => Object.keys(a.bonds ?? {}).filter((id) => a.bonds![id] === kind);

const set = (g: Guild, a: Adventurer, b: Adventurer, kind: Bond) => {
  a.bonds = { ...a.bonds, [b.id]: kind };
  b.bonds = { ...b.bonds, [a.id]: kind };
  log(g, { k: 'bond', a: a.id, b: b.id, t: kind });
};

/** After an outing together. How two people get on is settled by who they are, so it never depends on when this is asked. */
export function growBonds(g: Guild, party: Adventurer[]) {
  party.forEach((a, i) => party.slice(i + 1).forEach((b) => {
    const n = a.shared[b.id] ?? 0, cur = bondOf(a, b.id);
    // Rivals who keep surviving together make their peace, and so do any who marry.
    if (cur === 'rival' && (n >= BOND.peace || a.partnerId === b.id)) { set(g, a, b, 'friend'); return; }
    if (cur || n < BOND.shared || a.partnerId === b.id) return;
    const roll = rngFor(g.seed, 'bond', ...[a.id, b.id].sort()).next();
    if (roll < BOND.friends) set(g, a, b, 'friend');
    else if (roll < BOND.friends + BOND.rivals) set(g, a, b, 'rival');
  }));
}

/** Someone out without the rival they left at home has something to prove. */
export const provingThemselves = (g: Guild, a: Adventurer, party: string[]) =>
  withBond(a, 'rival').some((id) => !party.includes(id) && byId(g, id)?.state === 'active');
