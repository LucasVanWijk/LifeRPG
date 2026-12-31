import { describe, expect, it } from 'vitest';
import { PHASE_MS, RESOURCE_BUILDINGS } from './content';
import { makeExpedition } from './board';
import { advance, ctxFor, found, send, upgradeGuild } from './engine';
import { odds } from './resolve';
import { rngFor } from './rng';
import { foundTrio } from './testkit';
import type { Guild } from './types';

const NOW = Date.UTC(2026, 10, 5, 12);
const F = { name: 'T', town: 'T', charter: 'martial' as const, crestSeed: 1, seed: 42 };

describe('expeditions for one or two', () => {
  it('posts nothing but ordinary expeditions for one or two at Hall 1, and none that asks for a role', () => {
    for (let seed = 1; seed < 30; seed++) for (const o of found({ ...F, seed }, NOW).board) {
      expect(o.major, o.name).toBeFalsy();
      expect(o.maxParty).toBeLessThanOrEqual(2);
      expect(o.minParty).toBe(1);
      expect(o.needs).toEqual([]);
    }
  });

  it('posts major expeditions for a group from Hall 2', () => {
    let majors = 0, others = 0;
    for (let seed = 1; seed < 30; seed++) {
      const g0 = found({ ...F, seed }, NOW);
      const g = advance({ ...g0, renown: 300, buildings: g0.buildings.map((b) => (b.type === 'hall' ? { ...b, level: 3 } : b)) }, NOW + 24 * PHASE_MS).guild;
      for (const o of g.board) if (o.scale === 'expedition' && !o.recover) {
        if (o.major) { majors++; expect(o.minParty).toBeGreaterThanOrEqual(2); expect(o.maxParty).toBeGreaterThanOrEqual(o.minParty); }
        else { others++; expect(o.maxParty).toBeLessThanOrEqual(2); }
      }
    }
    expect(majors).toBeGreaterThan(5);
    expect(others).toBeGreaterThan(majors);
  });

  it('takes one or two hours at tier 1', () => {
    for (let i = 0; i < 40; i++) {
      const o = makeExpedition(rngFor(3, i), 'o' + i, 0, { maxTier: 1, regions: ['hearth'] });
      expect(o.phases).toBeLessThanOrEqual(2);
    }
  });

  it('sends a single starter out, with a fair chance of coming back well', () => {
    const g = found(F, NOW);
    const o = g.board.find((x) => x.scale === 'expedition')!;
    expect(send(g, o.id, [g.adventurers[0].id], 'steady').ok).toBe(true);
    const chance = odds(ctxFor(g, { ...o, conditions: [] }, [g.adventurers[0].id], 'steady').ctx).full;
    expect(chance).toBeGreaterThan(0.3);
  });
});

describe('saves from before the smaller roster', () => {
  const old = (): Guild => {
    const g = foundTrio(F, NOW);
    delete g.rules;
    g.buildings = g.buildings.filter((b) => ['hall', 'home', 'farm'].includes(b.type));
    g.construction = [{ id: 'c1', type: 'forestry', target: null, level: 1, left: 5, total: 12 }];
    g.board = g.board.map((o) => (o.scale === 'expedition' ? { ...o, minParty: 3, maxParty: 5 } : o));
    return g;
  };

  it('gain every resource building at level 1, keep everyone, and get a board for one or two', () => {
    const before = old(), g = upgradeGuild(before);
    for (const t of RESOURCE_BUILDINGS) expect(g.buildings.filter((b) => b.type === t).map((b) => b.level), t).toEqual([1]);
    expect(g.construction).toHaveLength(0);
    expect(g.adventurers.map((a) => a.id)).toEqual(before.adventurers.map((a) => a.id));
    expect(g.gold).toBe(before.gold);
    const exp = g.board.filter((o) => o.scale === 'expedition');
    expect(exp.length).toBeGreaterThan(0);
    for (const o of exp) expect(o.major || o.maxParty <= 2).toBe(true);
    expect(upgradeGuild(g)).toEqual(g);
  });

  it('leave a building that was already higher alone', () => {
    const g0 = old();
    g0.buildings.push({ id: 'q', type: 'quarry', level: 3 });
    expect(upgradeGuild(g0).buildings.filter((b) => b.type === 'quarry')).toEqual([{ id: 'q', type: 'quarry', level: 3 }]);
  });
});
