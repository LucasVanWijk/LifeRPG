// The other guild in the region. It only ever takes jobs that were about to leave the board anyway, so staying away costs
// nothing extra, and it never gets far ahead of a guild that has gone quiet.
import { DAYS_PER_YEAR, GUILD_NAMES, RIVAL } from './content';
import { hash, rngFor } from './rng';
import { outingRenown } from './resolve';
import { dayOf } from './town';
import { log } from './util';
import type { Guild, Offer, Outing, Rival } from './types';

export function rivalOf(g: Guild): Rival {
  if (!g.rival) {
    const names = [...GUILD_NAMES, ...RIVAL.names].filter((n) => n !== g.name);
    const them = Math.round(g.renown * RIVAL.start);
    g.rival = { name: names[hash(g.seed, 'rival') % names.length], crest: hash(g.seed, 'rival-crest'), renown: them, year: { you: g.renown, them }, won: 0, lost: 0, years: 0 };
  }
  return g.rival;
}

const worth = (o: Offer) => outingRenown(o, o.stages.map(() => 'clear' as const));
/** How good a year the rival is having, as a share of your renown: sometimes behind you, sometimes ahead. */
function form(g: Guild) {
  const [lo, hi] = RIVAL.form;
  return lo + (hi - lo) * rngFor(g.seed, 'rival-year', Math.floor(dayOf(g.t) / DAYS_PER_YEAR)).next();
}
/** Renown for the rival from a job. It gains faster the further behind it is, and never gets past what its year allows. */
function gain(g: Guild, n: number) {
  const r = rivalOf(g), gap = g.renown * form(g) + RIVAL.slack - r.renown;
  r.renown += Math.round(Math.max(0, Math.min(gap, n + gap * RIVAL.catchUp)));
}

/** The expeditions leaving the board today: the rival takes some of them, and all the ones it was after. */
export function rivalTakes(g: Guild, leaving: Offer[], day: number) {
  rivalOf(g);
  for (const o of leaving) {
    if (o.scale !== 'expedition' || o.recover || o.story) continue;
    if (!o.contested && !rngFor(g.seed, 'rival', day, o.id).chance(RIVAL.takes)) continue;
    gain(g, worth(o) * RIVAL.share);
    g.rival!.last = { name: o.name, day };
  }
}

/** A contested job is won by seeing it through. Gives what it does to the renown earned. */
export function contestHome(g: Guild, o: Outing, finished: boolean): number {
  const r = rivalOf(g);
  if (finished) { r.won++; log(g, { k: 'contestwon', o: o.id, t: o.offer.name, b: r.name }); return RIVAL.prize; }
  r.lost++;
  gain(g, worth(o.offer) * RIVAL.share);
  log(g, { k: 'contestlost', o: o.id, t: o.offer.name, b: r.name });
  return 1;
}

/** At the end of a year, who made more of a name for themselves. Quiet years aren't written down. */
export function rivalYear(g: Guild) {
  const r = rivalOf(g), you = g.renown - r.year.you, them = r.renown - r.year.them;
  if (you > 0) {
    if (you > them) r.years++;
    log(g, { k: 'rivalyear', t: r.name, b: you > them ? 'you' : 'them', v: Math.round(Math.abs(you - them)) });
  }
  r.year = { you: g.renown, them: r.renown };
}
