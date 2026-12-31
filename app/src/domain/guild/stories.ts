// Storylines: a real campaign the player chose tells a story in the guild. Finishing its quests opens the chapters one by
// one, completing it opens the finale. Chapters wait on the board for as long as it takes.
import { MAJOR, REGION_ORDER, SOLO_PARTY, tierLevels } from './content';
import type { ConditionId } from './content';
import { isActive } from './adventurer';
import { makeExpedition } from './board';
import { makeDraft } from './gear';
import { hash, rngFor } from './rng';
import { hallLevel, levelOf, tierLimit } from './town';
import { log, nextId } from './util';
import type { Guild, Offer, Outing, Story } from './types';

export const CHAPTERS = 4;
interface Arc { id: string; title: string; chapters: { name: string; text: string }[]; foe: string; end: string }
export const ARCS: Arc[] = [
  { id: 'map', title: 'The Torn Map', foe: 'The Keeper of the Last Door', end: 'The last piece fits. The door was never locked; it was waiting for someone who had walked the whole way.', chapters: [
    { name: 'The First Quarter', text: 'A quarter of a map turns up in an old coat, with half a name on the back.' },
    { name: 'The Cartographer’s Debt', text: 'The second piece hangs framed over a gambler’s table. He will not sell.' },
    { name: 'Where the Roads Stop', text: 'Three pieces, and they point somewhere no road goes.' },
    { name: 'The Last Door', text: 'The map is whole. Something has stood in front of that door for a very long time.' }] },
  { id: 'bell', title: 'The Bell Beneath the Lake', foe: 'The Drowned Abbot', end: 'The bell rings once in clear air and the lake goes still. In town, people sleep through the night.', chapters: [
    { name: 'A Sound at Night', text: 'Every night a bell rings, and there is no bell for ten miles.' },
    { name: 'The Fisher’s Tale', text: 'An old fisher once pulled up a rope that was tied to something heavy.' },
    { name: 'Low Water', text: 'The lake has dropped. There are roofs down there.' },
    { name: 'The Sunken Abbey', text: 'The way in is open, and the bell has started ringing by day.' }] },
  { id: 'crown', title: 'The Borrowed Crown', foe: 'The Pretender', end: 'The crown goes back where it belongs. Nobody quite remembers why they were afraid of him.', chapters: [
    { name: 'A Missing Crown', text: 'The crown in the chapel is brass. It has been for years, and nobody checked.' },
    { name: 'The Goldsmith’s Apprentice', text: 'Someone paid an apprentice to make a copy, and then to forget.' },
    { name: 'The Winter Camp', text: 'A man in the hills has been handing out titles, and people have begun to use them.' },
    { name: 'The Pretender’s Hall', text: 'He knows you are coming. He has set a place at the table.' }] },
  { id: 'garden', title: 'The Garden That Walked', foe: 'The Root Mother', end: 'She sinks back into the earth, content. By morning there is a single flower on the guild’s doorstep.', chapters: [
    { name: 'Hedges in the Wrong Place', text: 'The miller’s hedge is on the other side of the road this morning.' },
    { name: 'Seeds in a Pocket', text: 'A traveller sold seeds here last spring. Several people bought some.' },
    { name: 'The Green Mile', text: 'There is a wood now where the pasture was, and it is still arriving.' },
    { name: 'The Heart of the Garden', text: 'Something in the middle is calling it all home.' }] },
  { id: 'letter', title: 'Letters from Nobody', foe: 'The Unwritten One', end: 'The last letter is blank, and signed with thanks. The post comes on time from then on.', chapters: [
    { name: 'The First Letter', text: 'A letter arrives, addressed to someone who does not live here yet.' },
    { name: 'The Dead Post Road', text: 'The postmark is from a station that burned down before anyone was born.' },
    { name: 'The Sorting House', text: 'Thousands of letters, never sent. Some of them are about you.' },
    { name: 'The Return Address', text: 'One address is on every envelope. It is time to knock.' }] },
];
export const arcOf = (s: Pick<Story, 'arc'>) => ARCS.find((a) => a.id === s.arc) ?? ARCS[0];
export const chapterText = (g: Guild, o: Offer) => { const s = o.story && g.stories?.find((x) => x.camp === o.story!.camp); return s ? arcOf(s).chapters[o.story!.chapter].text : ''; };

/** What the campaign looks like in real life. */
export interface CampState { camp: string; name: string; seal: string; done: number; total: number; complete: boolean }

/** How hard the next chapter is: what suits the best person on the roster, within what the Hall can take on. */
function storyTier(g: Guild) {
  const top = Math.max(1, ...g.adventurers.filter(isActive).map((a) => a.level));
  const fit = [1, 2, 3, 4, 5].filter((t) => tierLevels(t)[0] <= top).length;
  return Math.max(1, Math.min(fit, tierLimit(g)));
}

function makeChapter(g: Guild, s: Story, chapter: number): Offer {
  const arc = arcOf(s), tier = storyTier(g), finale = chapter === CHAPTERS - 1;
  const major = finale && hallLevel(g) >= MAJOR.hall;
  const regions = REGION_ORDER.filter((_, i) => i <= levelOf(g, 'cartographer'));
  const o = makeExpedition(rngFor(g.seed, 'story', s.camp, chapter), 'st-' + s.camp + '-' + chapter, 0, { maxTier: tier, regions });
  // The dice may have picked an easier job; keep drawing until it is the tier this one should be, or take the best there is.
  let best = o;
  for (let i = 0; best.tier !== tier && i < 40; i++) {
    const x = makeExpedition(rngFor(g.seed, 'story', s.camp, chapter, i), o.id, 0, { maxTier: tier, regions });
    if (x.tier > best.tier) best = x;
  }
  const [minParty, maxParty] = major ? MAJOR.party(best.tier) : SOLO_PARTY;
  const stages = best.stages.map((x, i) => (finale && i === best.stages.length - 1 ? { ...x, title: arc.foe } : x));
  return { ...best, name: arc.chapters[chapter].name, stages, minParty, maxParty, needs: [], ...(major ? { major } : {}), expires: Number.MAX_SAFE_INTEGER, story: { camp: s.camp, chapter } };
}

/** Puts the next open chapter of every storyline on the board, and takes away any that shouldn't be there. */
export function placeChapters(g: Guild) {
  if (!g.stories?.length && !g.board.some((o) => o.story)) return;
  const want: Offer[] = [];
  for (const s of g.stories ?? []) {
    if (s.done >= s.open || s.done >= CHAPTERS || g.outings.some((o) => !o.done && o.offer.story?.camp === s.camp)) continue;
    const have = g.board.find((o) => o.story?.camp === s.camp && o.story.chapter === s.done);
    // It keeps up with the guild while it waits, but never gets easier.
    want.push(have && have.tier >= storyTier(g) ? have : pickHarder(have, makeChapter(g, s, s.done)));
  }
  const same = g.board.filter((o) => o.story).length === want.length && want.every((o) => g.board.includes(o));
  if (!same) g.board = [...g.board.filter((o) => !o.story), ...want];
}
const pickHarder = (a: Offer | undefined, b: Offer) => (a && a.tier >= b.tier ? a : b);

/** How many chapters this much of a campaign opens: the first three by its quests, the finale when it is complete. */
const opened = (c: CampState) => (c.complete ? CHAPTERS : c.total ? Math.min(CHAPTERS - 1, Math.floor((c.done / c.total) * CHAPTERS + 1e-9), c.done) : 0);

/**
 * Brings the storylines in line with the real campaigns that have one. A chapter that opened stays open while the campaign
 * has as many finished quests as it opened with, so adding quests closes nothing, and taking a quest back does.
 */
export function syncStories(g: Guild, camps: CampState[]): Guild {
  const before = g.stories ?? [];
  // A story that is switched off, or whose campaign is gone, keeps what was told so far and opens nothing more.
  const next: Story[] = before.filter((s) => s.done > 0 && !camps.some((c) => c.camp === s.camp)).map((s) => ({ ...s, at: s.at.slice(0, s.done), open: s.done }));
  for (const c of camps) {
    const s = before.find((x) => x.camp === c.camp) ?? { camp: c.camp, name: c.name, arc: ARCS[hash(g.seed, c.camp) % ARCS.length].id, at: [], open: 0, done: 0, seal: c.seal };
    const at = s.at.filter((n, i) => i < s.done || (c.done >= n && (i < CHAPTERS - 1 || c.complete)));
    while (at.length < opened(c)) at.push(c.done);
    next.push({ ...s, name: c.name, seal: c.seal, at, open: at.length });
  }
  if (JSON.stringify(next) === JSON.stringify(before)) return g;
  const out = structuredClone({ ...g, ledger: [], chronicle: [] }) as Guild;
  out.ledger = g.ledger; out.chronicle = g.chronicle; out.stories = next;
  placeChapters(out);
  return out;
}

/** A party is back from a chapter: on to the next one if they saw it through, and otherwise it goes back on the board. */
export function chapterHome(g: Guild, o: Outing, finished: boolean) {
  const ref = o.offer.story!, s = g.stories?.find((x) => x.camp === ref.camp);
  if (s && finished && s.done === ref.chapter) {
    s.done++;
    log(g, { k: s.done >= CHAPTERS ? 'storyend' : 'chapter', t: arcOf(s).title, b: s.name, v: s.done });
    if (s.done >= CHAPTERS) {
      const r = rngFor(g.seed, 'keepsake', s.camp);
      const d = makeDraft(r, Math.min(4, o.offer.tier), 'trinket', r.pick(['darkness', 'cold', 'beasts', 'cursed', 'plague', 'ambush'] as ConditionId[]));
      g.heirlooms.push({ ...d, id: nextId(g, 'i'), owner: 'guild', name: s.seal || s.name + ' Keepsake', heirloom: true, note: arcOf(s).title });
      log(g, { k: 'heirloom', t: s.seal || s.name + ' Keepsake' });
    }
  }
  placeChapters(g);
}
