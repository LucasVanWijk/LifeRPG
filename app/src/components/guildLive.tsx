// The parts of the guild that ask something of you, or that your real life feeds: decisions on the road, storylines, the town's event.
import { useMemo } from 'react';
import { realDuration } from '../domain/guild/adventurer';
import type { Way } from '../domain/guild/choices';
import { situation } from '../domain/guild/choices';
import { byId, decisionAt, decisionChances } from '../domain/guild/engine';
import { eventOf, eventProgress, prizeText } from '../domain/guild/events';
import { arcOf, CHAPTERS } from '../domain/guild/stories';
import type { Asked, Guild, Outing, Story } from '../domain/guild/types';
import { useStore } from '../state/store';
import { Bar } from './guildParts';
import { Icon } from './Icon';

const pct = (p: number) => Math.round(p * 100) + '%';
const ask = (g: Guild, id: string, who?: string) => situation(id).text.replace('{who}', byId(g, who)?.first ?? 'Someone');

/** What a party came to on the road, once it has been settled. */
export function AskedLine({ g, q }: { g: Guild; q: Asked }) {
  const o = situation(q.sit).options.find((x) => x.id === q.way)!;
  return <span className="muted" style={{ display: 'block', fontSize: 13, paddingBottom: 3 }}>{ask(g, q.sit, q.who)} {q.you ? 'You said: ' : 'They chose: '}{o.label.toLowerCase()}.</span>;
}

/** The decision a party is facing, with the odds of each way of going about it. */
export function DecisionPanel({ g, o, now }: { g: Guild; o: Outing; now: number }) {
  const { actions } = useStore();
  const d = decisionAt(o, now);
  const chances = useMemo(() => (d ? decisionChances(g, o, d.stage) : {}), [o, d?.stage]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null;
  return (
    <div className="panel" role="group" aria-label="A decision" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: 8, borderColor: 'var(--q-wax)' }}>
      <span className="label">{d.you ? 'You have sent word' : 'They could use a word from you'} · {realDuration(d.closes - now)} left</span>
      <strong className="heading" style={{ fontSize: 18, lineHeight: 1.2 }}>{ask(g, d.sit.id, d.who)}</strong>
      <span className="muted" style={{ fontSize: 13 }}>Ahead: {o.offer.stages[d.stage].title.toLowerCase()}.</span>
      <div className="choice-list">
        {d.sit.options.map((x) => {
          const c = chances[x.id as Way], on = d.way === x.id;
          return (
            <button key={x.id} className="opt-btn" aria-pressed={on} onClick={() => actions.decide(o.id, d.stage, x.id)} style={{ gap: 10, textAlign: 'left' }}>
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span className="heading" style={{ fontSize: 16 }}>{x.label}{on && <span className="muted" style={{ fontFamily: 'var(--font-body)', fontWeight: 400, fontSize: 12 }}> · {d.you ? 'your word' : 'what they would do'}</span>}</span>
                <span className="muted" style={{ fontSize: 12 }}>{x.text}</span>
                {c && <span className="tnum" style={{ fontSize: 12 }}>Goes well {pct(c[0])} · a close call {pct(c[1])} · goes wrong {pct(c[2])}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <span className="muted" style={{ fontSize: 12 }}>Nobody waits for an answer. If you leave it, they do what they think best.</span>
    </div>
  );
}

/** The town's event while it is on: what real life has put into it so far. */
export function EventPanel({ g, now }: { g: Guild; now: number }) {
  const e = g.event;
  if (!e || e.state !== 'on') return null;
  const ev = eventOf(e.id), got = eventProgress(g), met = got >= e.goal;
  return (
    <section className="panel" style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ color: 'var(--q-wax)' }}><Icon n={ev.icon} size={17} /></span>
        <span className="heading" style={{ fontSize: 18, flex: 1, minWidth: 0 }}>{ev.name}</span>
        <span className="muted tnum" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{realDuration(Math.max(0, e.end - now))} left</span>
      </div>
      <Bar value={Math.min(got, e.goal)} max={e.goal} color={met ? 'var(--q-moss)' : 'var(--color-accent-500)'} label={ev.name + ' progress'} />
      <span style={{ fontSize: 13 }}><span className="tnum">{Math.min(got, e.goal)} of {e.goal}.</span> {met ? 'The goal is met. On the last day it brings ' + prizeText(g, e.id) + '.' : ev.text + ' Every real quest counts for 2, every habit check-in for 1. Reaching the goal brings ' + prizeText(g, e.id) + '; missing it costs nothing.'}</span>
    </section>
  );
}

/** Where a storyline stands, in a line. */
export function storyLine(g: Guild, s: Story) {
  if (s.done >= CHAPTERS) return 'Told to the end';
  if (g.outings.some((o) => !o.done && o.offer.story?.camp === s.camp)) return 'Chapter ' + (s.done + 1) + ' is under way';
  if (s.open > s.done) return 'Chapter ' + (s.done + 1) + ' is on the board';
  return s.done === CHAPTERS - 1 ? 'Finish the campaign to open the finale' : 'More of its quests open chapter ' + (s.done + 1);
}
export function StoryRow({ g, s }: { g: Guild; s: Story }) {
  const arc = arcOf(s);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 2px', borderTop: '1px solid var(--q-rule)' }}>
      <span style={{ color: 'var(--color-accent-700)' }}><Icon n="book-open" size={18} /></span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="heading" style={{ fontSize: 16, display: 'block' }}>{arc.title}</span>
        <span className="muted" style={{ fontSize: 12, display: 'block' }}>{s.name} · {storyLine(g, s)}</span>
        {s.done >= CHAPTERS && <span style={{ fontSize: 13, fontStyle: 'italic', display: 'block' }}>{arc.end}</span>}
      </span>
      <span className="tnum muted" style={{ fontSize: 13 }}>{s.done} / {CHAPTERS}</span>
    </div>
  );
}
/** Stories worth showing: those still being told, and those told to the end. */
export const liveStories = (g: Guild, camps: Record<string, { story?: boolean }>) => (g.stories ?? []).filter((s) => s.done >= CHAPTERS || camps[s.camp]?.story);
