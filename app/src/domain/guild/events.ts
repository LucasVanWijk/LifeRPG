// Once a game year (8 real days) the town gets something up. Real quests and habits done while it runs fill the goal, and on
// the last day it pays off. Missing it costs nothing.
import type { IconName } from '../../components/Icon';
import { DAYS_PER_YEAR, EVENT, PHASE_MS, PHASES_PER_DAY } from './content';
import { isActive } from './adventurer';
import { rngFor } from './rng';
import { hallLevel, storageCap } from './town';
import { log } from './util';
import type { Adventurer, Guild, LedgerEntry } from './types';

export type EventId = 'fair' | 'fever' | 'raiders' | 'raising' | 'tourney';
export const EVENTS: Record<EventId, { name: string; text: string; won: string; icon: IconName }> = {
  fair: { name: 'The Lantern Fair', text: 'The town wants a fair worth travelling for.', won: 'The fair was packed until the lanterns burned out', icon: 'sparkles' },
  fever: { name: 'The Red Fever', text: 'A fever is going round, and everyone is needed.', won: 'The fever broke, and everyone in the guild rested and mended', icon: 'heart' },
  raiders: { name: 'Raiders on the Hills', text: 'Fires have been seen on the hills. The walls need people.', won: 'The raiders took one look at the walls and left', icon: 'shield' },
  raising: { name: 'The Great Raising', text: 'The whole town is laying in timber and stone.', won: 'The yards are full of timber and stone', icon: 'hammer' },
  tourney: { name: 'The Midsummer Tourney', text: 'There will be a tourney, and the guild means to enter it.', won: 'The guild’s people came home from the tourney with new tricks', icon: 'trophy' },
};
export const eventOf = (id: string) => EVENTS[id as EventId] ?? EVENTS.fair;
/** What winning is worth now, in words. */
export function prizeText(g: Guild, id: string): string {
  const h = hallLevel(g);
  switch (id as EventId) {
    case 'fever': return 'every wound half as long to heal, and everyone rested';
    case 'raiders': return EVENT.renown * h + ' renown';
    case 'raising': return Math.round(storageCap(g) * EVENT.stock) + ' wood and stone';
    case 'tourney': return EVENT.xp * h + ' XP for everyone on the roster';
    default: return EVENT.gold * h + ' gold';
  }
}

const POINTS: Record<LedgerEntry['kind'], number> = { quest: EVENT.quest, habit: EVENT.habit, campaign: EVENT.campaign };
const points = (g: Guild, from: number, to: number) => g.ledger.reduce((n, e) => n + (e.at >= from && e.at < to ? POINTS[e.kind] ?? 0 : 0), 0);
/** Real quests and habits since it began. Counted from the ledger, so taking one back counts back too. */
export const eventProgress = (g: Guild) => (g.event ? points(g, g.event.at, g.event.end) : 0);

/** Once a day: starts this year's event, or ends the one that is on. */
export function eventDay(g: Guild, day: number, gain: (a: Adventurer, xp: number) => void) {
  const now = day * PHASES_PER_DAY * PHASE_MS;
  if (g.event?.state === 'on' && now >= g.event.end) finish(g, gain);
  if (day % DAYS_PER_YEAR !== EVENT.day || g.event?.state === 'on') return;
  const span = EVENT.days * PHASES_PER_DAY * PHASE_MS;
  const ids = (Object.keys(EVENTS) as EventId[]).filter((x) => x !== g.event?.id);
  // The goal follows how busy the player has been lately, a little under it.
  const goal = Math.max(EVENT.goal[0], Math.min(EVENT.goal[1], Math.round(points(g, now - span, now) * EVENT.reach)));
  g.event = { id: rngFor(g.seed, 'event', day).pick(ids), at: now, end: now + span, goal, state: 'on' };
}

function finish(g: Guild, gain: (a: Adventurer, xp: number) => void) {
  const e = g.event!, got = eventProgress(g);
  if (got < e.goal) { e.state = 'over'; if (got > 0) log(g, { k: 'eventover', t: e.id }); return; }
  e.state = 'won';
  e.paid = prizeText(g, e.id);
  g.eventsWon = (g.eventsWon ?? 0) + 1;
  log(g, { k: 'eventwon', t: e.id, v: e.id === 'fair' ? EVENT.gold * hallLevel(g) : undefined });
  const h = hallLevel(g), people = g.adventurers.filter(isActive);
  switch (e.id as EventId) {
    case 'fair': g.gold += EVENT.gold * h; break;
    case 'raiders': g.renown += EVENT.renown * h; break;
    case 'raising': {
      const cap = storageCap(g), n = Math.round(cap * EVENT.stock);
      for (const k of ['wood', 'stone'] as const) g.stock[k] = Math.max(g.stock[k], Math.min(cap, g.stock[k] + n));
      break;
    }
    case 'tourney': for (const a of people) gain(a, EVENT.xp * h); break;
    case 'fever': for (const a of people) { for (const w of a.wounds) w.left /= 2; if (!a.awayOn) a.stamina = Math.max(a.stamina, 60); }
  }
}
