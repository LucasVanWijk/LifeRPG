// Decisions on the road. An expedition reaches one or two points where the party could go about it differently. The outcome
// is still settled when they leave, with what they would do themselves (which depends on their stance), so nothing ever
// waits for an answer; answering in time plays the rest of the trip again with that choice.
import type { StageKind, Stance } from './content';
import { hash, rng } from './rng';
import type { Offer } from './types';

/** What a choice changes about the stage it comes before. */
export interface Effect {
  /** Added to the check. */
  margin?: number;
  /** Multiplies that stage's loot, and the chance of wounds there. */
  loot?: number;
  injury?: number;
  /** Stamina before the stage. */
  stamina?: number;
  /** The wounds of the stage before become one grade lighter. */
  mend?: boolean;
  /** They go home with what they have. */
  home?: boolean;
}
export type Way = 'careful' | 'plain' | 'daring';
export interface Option { id: Way; label: string; text: string; effect: Effect }
export interface Situation { id: string; text: string; options: Option[] }

const opt = (id: Way, label: string, text: string, effect: Effect = {}): Option => ({ id, label, text, effect });
const S = (id: string, text: string, ...options: Option[]): Situation => ({ id, text, options });

/** When somebody was hurt at the stage before. */
export const HURT: Situation = S('hurt', '{who} is hurt, and there is more to come.',
  opt('careful', 'Turn back', 'Home with what they have.', { home: true }),
  opt('plain', 'Press on', 'As planned.'),
  opt('daring', 'Bind the wounds first', 'The fresh wounds become one grade lighter, but whatever is ahead hears them: −2 on the next check and half its loot.', { mend: true, margin: -2, loot: 0.5 }));

export const SITUATIONS: Record<Exclude<StageKind, 'rest'>, Situation[]> = {
  combat: [
    S('unseen', 'They have not been seen yet.',
      opt('careful', 'Slip past', '+4 on the check, half the wounds, a quarter of the loot.', { margin: 4, injury: 0.5, loot: 0.25 }),
      opt('plain', 'Fight them fairly', 'As planned.'),
      opt('daring', 'Strike first, and hard', '−2 on the check, more wounds, 60% more loot.', { margin: -2, injury: 1.25, loot: 1.6 })),
    S('parley', 'Someone on the other side wants to talk.',
      opt('careful', 'Pay them off', '+5 on the check and few wounds, but nothing gained here.', { margin: 5, injury: 0.4, loot: 0 }),
      opt('plain', 'Refuse', 'As planned.'),
      opt('daring', 'Demand their purses', '−3 on the check, twice the loot.', { margin: -3, injury: 1.2, loot: 2 })),
  ],
  hazard: [
    S('bridge', 'The bridge is out.',
      opt('careful', 'Take the long way round', '+4 on the check, and it costs 12 stamina.', { margin: 4, injury: 0.6, stamina: -12 }),
      opt('plain', 'Cross where it is shallow', 'As planned.'),
      opt('daring', 'Jump it with the packs on', '−2 on the check, 60% more loot.', { margin: -2, injury: 1.25, loot: 1.6 })),
    S('glint', 'Something glints below the path.',
      opt('careful', 'Leave it, and rope up', '+3 on the check, half the loot.', { margin: 3, injury: 0.6, loot: 0.5 }),
      opt('plain', 'Keep moving', 'As planned.'),
      opt('daring', 'Climb down for it', '−3 on the check, twice the loot.', { margin: -3, injury: 1.2, loot: 2 })),
  ],
  trap: [
    S('second-door', 'There is a second, unguarded way in.',
      opt('careful', 'Take the unguarded way', '+4 on the check, a third of the loot.', { margin: 4, injury: 0.5, loot: 0.33 }),
      opt('plain', 'Work through the lock', 'As planned.'),
      opt('daring', 'Force it open', '−2 on the check, 60% more loot.', { margin: -2, injury: 1.25, loot: 1.6 })),
  ],
  endurance: [
    S('night', 'Night is coming down and the camp is far.',
      opt('careful', 'Stop and sleep', '+2 on the check and 10 stamina back, but half the loot.', { margin: 2, stamina: 10, loot: 0.5 }),
      opt('plain', 'Keep a steady pace', 'As planned.'),
      opt('daring', 'March through the night', 'Costs 12 stamina, 60% more loot.', { margin: -1, stamina: -12, loot: 1.6 })),
  ],
  boss: [
    S('asleep', 'It is asleep, with the hoard under its head.',
      opt('careful', 'Lay a trap and wait', '+3 on the check, fewer wounds, 40% less loot.', { margin: 3, injury: 0.6, loot: 0.6 }),
      opt('plain', 'Wake it and fight', 'As planned.'),
      opt('daring', 'Go for the hoard first', '−3 on the check, 60% more loot.', { margin: -3, injury: 1.25, loot: 1.6 })),
    S('wounded-boss', 'It has been wounded before, and it favours one side.',
      opt('careful', 'Wear it down', '+3 on the check, and it costs 12 stamina.', { margin: 3, injury: 0.8, stamina: -12 }),
      opt('plain', 'Fight as planned', 'As planned.'),
      opt('daring', 'One big blow', '−2 on the check, 40% more loot.', { margin: -2, loot: 1.4 })),
  ],
};
const ALL: Situation[] = [HURT, ...Object.values(SITUATIONS).flat()];
export const situation = (id: string) => ALL.find((s) => s.id === id) ?? HURT;

/** What the party does when nobody tells them. Hurt, the Cautious turn back and everyone else presses on. */
export function defaultWay(s: Situation, stance: Stance): Way {
  if (stance === 'cautious') return 'careful';
  return stance === 'bold' && s.id !== 'hurt' ? 'daring' : 'plain';
}

const memo = new WeakMap<Offer, number[]>();
/** The stages a decision comes before: one on a short expedition, two on a longer one, three on an odyssey. */
export function choiceStages(o: Offer): number[] {
  let out = memo.get(o);
  if (out) return out;
  const open = o.scale === 'odd' ? [] : o.stages.map((_, i) => i).filter((i) => i > 0 && o.stages[i].kind !== 'rest');
  const want = o.scale === 'odyssey' ? 3 : o.stages.length >= 6 ? 2 : 1;
  const r = rng(hash(o.id, o.name, 'choices'));
  while (open.length > want) open.splice(r.int(0, open.length - 1), 1);
  out = open;
  memo.set(o, out);
  return out;
}

/** Which situation it is: about the wounded if anyone was just hurt, otherwise about what lies ahead. */
export function situationAt(o: Offer, stage: number, hurt: boolean): Situation {
  if (hurt) return HURT;
  const pool = SITUATIONS[o.stages[stage].kind as Exclude<StageKind, 'rest'>];
  return pool[hash(o.id, stage, 'situation') % pool.length];
}
