// The six ways the guild asks something of you or answers to your real life: decisions, dilemmas, stories, bonds, the rival, the event.
import { describe, expect, it } from 'vitest';
import type { Data, Quest } from '../model';
import { emptyData } from '../model';
import { completeQuest, settleStories, undoQuest } from '../logic';
import { SITUATIONS, choiceStages, defaultWay } from './choices';
import { DAYS_PER_YEAR, EVENT, MAJOR, PHASE_MS, PHASES_PER_DAY, REGION_ORDER, RIVAL } from './content';
import type { Stance } from './content';
import { makeExpedition } from './board';
import { advance, canPush, ctxFor, decide, decisionAt, decisionChances, expectedBack, payReal, refund, send, tend, tendCost, upgradeGuild } from './engine';
import { eventProgress } from './events';
import { growBonds } from './bonds';
import { odds, resolve } from './resolve';
import { rivalTakes } from './rival';
import { rngFor } from './rng';
import { CHAPTERS } from './stories';
import { stageLines } from './text';
import { foundTrio } from './testkit';
import type { Guild, Offer, Outing } from './types';

const NOW = 1_700_000_000_000;
const DAY = PHASES_PER_DAY * PHASE_MS;
const fresh = (seed = 5) => foundTrio({ name: 'The Test Company', town: 'Testford', charter: 'martial', crestSeed: 1, seed }, NOW);
const ok = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error((r as unknown as { reason: string }).reason); return (r as unknown as { guild: Guild }).guild; };
const to = (g: Guild, t: number) => advance(g, g.founded + t).guild;
const offerOf = (i: number, over: Partial<Offer> = {}): Offer => ({ ...makeExpedition(rngFor(i, 'x'), 'x' + i, 0, { maxTier: 5, regions: REGION_ORDER }), ...over });
/** One adventurer sent on offer `i`, and the outing. */
const sent = (i: number, stance: Stance = 'steady', push = false) => {
  const g = fresh();
  g.board.push(offerOf(i, { minParty: 1, needs: [] }));
  const out = ok(send(g, 'x' + i, [g.adventurers[0].id], stance, push));
  return { g: out, o: out.outings.at(-1)! };
};
const planned = (o: Outing) => Math.round(o.departAt + o.slot! * (o.offer.stages.length + 1));

describe('decisions on the road', () => {
  it('keeps the odds honest for every stance, for long and short trips', () => {
    let worst = 0;
    for (const stance of ['cautious', 'steady', 'bold'] as Stance[]) for (const i of [2, 7, 11]) {
      const g = fresh(i), { ctx } = ctxFor(g, offerOf(i), g.adventurers.map((a) => a.id), stance);
      ctx.members = ctx.members.map((m) => ({ ...m, rating: ctx.offer.tier * 5 }));
      const o = odds(ctx), N = 6000;
      let full = 0, back = 0, major = 0, gold = 0;
      const hurt = new Map<string, number>();
      for (let k = 0; k < N; k++) {
        const r = resolve(ctx, rngFor(77, i, k));
        if (r.stages.length === ctx.offer.stages.length && r.stages.every((s) => s.outcome !== 'fail')) full++;
        if (r.turnedBack) back++;
        if (Object.values(r.members).some((m) => m.wounds?.some((w) => w.severity === 'major'))) major++;
        for (const [id, m] of Object.entries(r.members)) if (m.wounds?.length) hurt.set(id, (hurt.get(id) ?? 0) + 1);
        gold += r.loot.gold;
      }
      for (const [a, b] of [[full / N, o.full], [back / N, o.turnBack], [major / N, o.anyMajor], ...ctx.members.map((m) => [(hurt.get(m.id) ?? 0) / N, o.injury[m.id]])]) worst = Math.max(worst, Math.abs(a - b));
      expect(Math.abs(gold / N - o.loot.gold)).toBeLessThan(1.5 + o.loot.gold * 0.05);
    }
    expect(worst).toBeLessThan(0.03);
  });

  it('never holds a party up: nobody answering changes nothing, and answering never brings them home later than planned', () => {
    let answered = 0;
    for (let i = 0; i < 40; i++) {
      const { g, o } = sent(i);
      expect(o.returnAt).toBeLessThanOrEqual(planned(o));
      const k = choiceStages(o.offer)[0];
      if (k - 1 >= o.stageAt.length) continue;
      const at = to(g, o.stageAt[k - 1]);
      const cur = at.outings.find((x) => x.id === o.id)!, d = decisionAt(cur, at.t);
      if (!d) continue;
      expect(d.stage).toBe(k);
      for (const w of d.sit.options) {
        const after = ok(decide(at, o.id, k, w.id)), x = after.outings.find((y) => y.id === o.id)!;
        // What has happened stays, and time never runs over.
        expect(x.result.stages.slice(0, k).map((s) => s.outcome)).toEqual(o.result.stages.slice(0, k).map((s) => s.outcome));
        expect(x.stageAt.slice(0, k)).toEqual(o.stageAt.slice(0, k));
        expect(x.returnAt).toBeLessThanOrEqual(planned(o));
        expect(decisionAt(x, after.t)).toMatchObject({ way: w.id, you: true });
        if (w.id === d.way) expect(x.result.stages).toEqual(o.result.stages);
        if (w.effect.home) expect(x.result.stages).toHaveLength(k);
        const back = to(after, x.returnAt);
        expect(back.outings.find((y) => y.id === o.id)).toMatchObject({ done: true });
        expect(back.outings.find((y) => y.id === o.id)!.ctx).toBeUndefined();
      }
      // Once the next stage begins it is too late.
      expect(decide(to(g, d.closes), o.id, k, 'careful').ok).toBe(false);
      answered++;
    }
    expect(answered).toBeGreaterThan(25);
  });

  it('does not give away an early return, and survives being saved', () => {
    const early = Array.from({ length: 60 }, (_, i) => sent(i, 'cautious')).find(({ o }) => o.result.turnedBack)!;
    expect(expectedBack(early.o, early.g.t)).toBe(planned(early.o));
    const { g, o } = Array.from({ length: 30 }, (_, i) => sent(i)).find(({ o }) => o.result.asked?.length)!, k = o.result.asked![0].stage;
    const at = to(g, o.stageAt[k - 1]);
    const saved = upgradeGuild(JSON.parse(JSON.stringify(at)));
    expect(ok(decide(saved, o.id, k, 'daring')).outings.at(-1)!.result).toEqual(ok(decide(at, o.id, k, 'daring')).outings.at(-1)!.result);
  });

  it('shows chances that follow the choice, and makes the bold daring and the cautious turn back when hurt', () => {
    const { g, o } = Array.from({ length: 30 }, (_, i) => sent(i)).find(({ o }) => o.result.asked?.[0] && o.result.asked[0].sit !== 'hurt' && ['unseen', 'parley'].includes(o.result.asked[0].sit))!;
    const c = decisionChances(g, o, o.result.asked![0].stage);
    expect(c.careful![2]).toBeLessThanOrEqual(c.plain![2]);
    expect(c.plain![2]).toBeLessThanOrEqual(c.daring![2]);
    expect(c.plain!.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(defaultWay(SITUATIONS.combat[0], 'bold')).toBe('daring');
    expect(sent(1, 'cautious').o.result.asked?.every((q) => q.way === 'careful') ?? true).toBe(true);
  });
});

describe('reports', () => {
  it('never pairs someone out alone with themselves', () => {
    for (let i = 0; i < 40; i++) {
      const { g, o } = sent(i), name = g.adventurers[0].first;
      o.result.stages.forEach((_, k) => expect(stageLines(g, o, k)[0]).not.toMatch(new RegExp(name + ' and ' + name + '|others')));
    }
  });
});

describe('injury dilemmas', () => {
  const wounded = () => { const g = fresh(); g.adventurers[0].wounds.push({ id: 'w1', source: 'physical', severity: 'minor', text: 'a cut', left: 30, total: 30 }); return g; };

  it('pays more for going out hurt, and sometimes the wound turns major', () => {
    const g = wounded(), who = [g.adventurers[0].id], offer = offerOf(1, { minParty: 1, needs: [] });
    expect(canPush(fresh(), offer, [fresh().adventurers[0].id])).toBe(false);
    expect(odds(ctxFor(g, offer, who, 'steady', true).ctx).loot.gold).toBeGreaterThan(odds(ctxFor(g, offer, who, 'steady').ctx).loot.gold * 1.15);
    let worse = 0;
    for (let i = 0; i < 120; i++) {
      const x = wounded(); x.seed = i; x.board.push(offerOf(1, { minParty: 1, needs: [] }));
      const s = ok(send(x, 'x1', who, 'steady', true)), o = s.outings.at(-1)!;
      if (to(s, o.returnAt).chronicle.some((e) => e.k === 'worse')) worse++;
    }
    expect(worse / 120).toBeGreaterThan(0.15);
    expect(worse / 120).toBeLessThan(0.45);
  });

  it('halves a wound for gold, once', () => {
    const g = wounded(), id = g.adventurers[0].id, cost = tendCost(g.adventurers[0].wounds[0]);
    const t = ok(tend(g, id, 'w1'));
    expect(t.adventurers[0].wounds[0].left).toBe(15);
    expect(t.gold).toBe(g.gold - cost);
    expect(tend(t, id, 'w1').ok).toBe(false);
    expect(tend({ ...g, gold: 0 }, id, 'w1').ok).toBe(false);
  });
});

describe('storylines', () => {
  const quest = (id: number): Quest => ({ id, title: 'Q' + id, quad: 'main', size: 'M', status: 'todo', campaign: 'c1', steps: [], doneOn: null } as unknown as Quest);
  const base = (n: number, story = true): Data => settleStories({ ...emptyData(), guild: fresh(), quests: Array.from({ length: n }, (_, i) => quest(i + 1)), camps: { c1: { name: 'Move house', short: 'Move', desc: '', xp: 100, gold: 50, seal: 'The Brass Key', icon: 'home', story } } });
  const finish = (d: Data, id: number) => settleStories(completeQuest(d, id, '2026-01-01')!.data);
  const chapters = (d: Data) => d.guild!.board.filter((o) => o.story).map((o) => o.story!.chapter);
  /** Sends someone who can't fail on the chapter that is waiting. */
  const play = (d: Data): Data => {
    const g = structuredClone(d.guild!), o = g.board.find((x) => x.story)!;
    for (const a of g.adventurers) { a.attrs = { might: 99, finesse: 99, wits: 99, spirit: 99 }; a.level = 40; a.wounds = []; a.stamina = 100; a.fatigue = 0; }
    const s = ok(send(g, o.id, g.adventurers.slice(0, o.minParty).map((a) => a.id), 'steady'));
    return settleStories({ ...d, guild: to(s, s.outings.at(-1)!.returnAt) });
  };

  it('only tells a story for campaigns that ask for one', () => {
    const d = finish(finish(base(4, false), 1), 2);
    expect(d.guild!.stories ?? []).toEqual([]);
    expect(chapters(d)).toEqual([]);
  });

  it('opens chapters with real quests, one on the board at a time, and never lets them expire', () => {
    let d = base(4);
    expect(chapters(d)).toEqual([]);
    d = finish(finish(d, 1), 2);
    expect(d.guild!.stories![0]).toMatchObject({ open: 2, done: 0 });
    expect(chapters(d)).toEqual([0]);
    const later = to(d.guild!, d.guild!.t + 90 * DAY);
    expect(later.board.filter((o) => o.story)).toHaveLength(1);
  });

  it('takes a chapter back with the quest, but closes nothing when quests are added', () => {
    const one = finish(base(4), 1);
    expect(chapters(settleStories(undoQuest(one, 1, '2026-01-01').data))).toEqual([]);
    expect(chapters(settleStories({ ...one, quests: [...one.quests, ...[11, 12, 13, 14, 15, 16].map(quest)] }))).toEqual([0]);
  });

  it('runs to a finale once the campaign is complete, and leaves an heirloom', () => {
    let d = base(4);
    for (const id of [1, 2, 3, 4]) d = finish(d, id);
    expect(d.camps.c1.completedOn).toBeTruthy();
    for (let i = 0; i < 12 && d.guild!.stories![0].done < CHAPTERS; i++) d = play(d);
    expect(d.guild!.stories![0].done).toBe(CHAPTERS);
    expect(chapters(d)).toEqual([]);
    expect(d.guild!.heirlooms.filter((x) => x.name === 'The Brass Key')).toHaveLength(1);
    // Told is told, even if the campaign goes.
    expect(settleStories({ ...d, camps: {} }).guild!.stories).toHaveLength(1);
  });
});

describe('friends and rivals', () => {
  it('forms after a few outings, both ways, and matters in a party', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 30; seed++) {
      const g = fresh(seed), [a, b, c] = g.adventurers;
      growBonds(g, [a, b]);
      expect(a.bonds).toBeUndefined();
      a.shared[b.id] = b.shared[a.id] = 3;
      growBonds(g, [a, b]);
      expect(a.bonds?.[b.id]).toBe(b.bonds?.[a.id]);
      const kind = a.bonds?.[b.id];
      seen.add(kind ?? 'none');
      if (!kind) continue;
      const offer = offerOf(2, { minParty: 2, maxParty: 4, conditions: [], tier: 3 });
      const full = (x: Guild, p: string[]) => { const { ctx } = ctxFor(x, offer, p, 'steady'); return odds({ ...ctx, members: ctx.members.map((m) => ({ ...m, rating: 16 })) }).full; };
      const plain = structuredClone(g); for (const x of plain.adventurers) delete x.bonds;
      const together = full(g, [a.id, b.id]), without = full(plain, [a.id, b.id]);
      if (kind === 'friend') expect(together).toBeGreaterThan(without); else expect(together).toBeLessThan(without);
      const xp = (x: Guild) => ctxFor(x, offer, [a.id, c.id], 'steady').ctx.members[0].xpMult;
      if (kind === 'rival') {
        expect(xp(g)).toBeCloseTo(xp(plain) * 1.1, 6);
        a.shared[b.id] = b.shared[a.id] = 8;
        growBonds(g, [a, b]);
        expect(a.bonds![b.id]).toBe('friend');
      } else expect(xp(g)).toBe(xp(plain));
    }
    expect([...seen].sort()).toEqual(['friend', 'none', 'rival']);
  });
});

describe('the rival guild', () => {
  it('only takes what was leaving anyway, and stays within reach of a guild that is away for months', () => {
    const g = { ...fresh(), renown: 200 };
    const away = to(g, 700 * DAY);
    expect(away.renown).toBe(200);
    expect(away.rival!.renown).toBeLessThanOrEqual(200 * RIVAL.form[1] + RIVAL.slack);
    expect(away.gold).toBeGreaterThanOrEqual(g.gold);
    const x = fresh(); x.renown = 100;
    const keep = offerOf(1, { story: { camp: 'c', chapter: 0 } });
    const had = x.rival!.renown;
    rivalTakes(x, [keep, offerOf(2, { recover: 'a1' })], 3);
    expect(x.rival!.renown).toBe(had);
  });

  it('is beaten to a contested job by seeing it through', () => {
    const run = (contested: boolean, rating: number) => {
      const g = fresh();
      for (const a of g.adventurers) a.attrs = { might: rating, finesse: rating, wits: rating, spirit: rating };
      g.board.push(offerOf(4, { minParty: 1, maxParty: 4, needs: [], major: true, contested }));
      const s = ok(send(g, 'x4', g.adventurers.map((a) => a.id), 'steady'));
      return to(s, s.outings.at(-1)!.returnAt);
    };
    const won = run(true, 99), plain = run(false, 99);
    expect(won.rival).toMatchObject({ won: 1, lost: 0 });
    expect(won.outings.at(-1)!.renown).toBe(Math.round(plain.outings.at(-1)!.renown! * RIVAL.prize));
    expect(MAJOR.renown).toBeGreaterThan(1);
    expect(run(true, 1).rival).toMatchObject({ won: 0, lost: 1 });
  });
});

describe('the town event', () => {
  const pay = (g: Guild, key: string, kind: 'quest' | 'habit' = 'quest') => payReal(g, { key, xp: 10, gold: 5, kind, title: key, date: '', attr: 'main', notable: false }).guild;
  const open = () => to(fresh(), EVENT.day * DAY + 1);

  it('comes once a year, is filled by real quests and habits, and gives back what is undone', () => {
    let g = open();
    expect(g.event).toMatchObject({ state: 'on', goal: EVENT.goal[0] });
    g = pay(pay(g, 'q:1'), 'h:1', 'habit');
    expect(eventProgress(g)).toBe(3);
    expect(eventProgress(refund(g, 'q:1'))).toBe(1);
    expect(to(g, (EVENT.day + DAYS_PER_YEAR) * DAY + 1).event).toMatchObject({ state: 'on' });
  });

  it('pays when the goal was met, and takes nothing when it was not', () => {
    let g = open();
    for (let i = 0; i < 3; i++) g = pay(g, 'q:' + i);
    const end = g.event!.end;
    const won = to(g, end), lost = to(open(), end);
    expect(won.event!.state).toBe('won');
    expect(won.eventsWon).toBe(1);
    expect(won.chronicle.some((e) => e.k === 'eventwon')).toBe(true);
    expect(lost.event!.state).toBe('over');
    expect(lost.chronicle.some((e) => e.k === 'eventover')).toBe(false);
    expect(lost.renown).toBe(open().renown);
  });

  it('gives the same guild however often it is opened, over a year and a half', () => {
    const g = pay(open(), 'q:1'), end = 100 * DAY;
    let many = g;
    for (let t = g.t; t < end; t += 7.3 * PHASE_MS) many = to(many, t);
    expect(JSON.stringify(to(many, end))).toBe(JSON.stringify(to(g, end)));
  });
});
