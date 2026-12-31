import { useState } from 'react';
import { addDays, dayDiff, weekdayDate } from '../domain/dates';
import { fromMinutes, toMinutes } from '../domain/calendar';
import { repeatText } from '../domain/calendar';
import { REMIND_ALL_DAY, REMIND_TIMED, remindText } from '../domain/reminders';
import { askToNotify, notifyState } from '../notify';
import type { CalEvent, Repeat } from '../domain/model';
import { Icon } from '../components/Icon';
import { LinkText } from '../components/RichText';
import { mapsUrl } from '../domain/notes';
import { linkedQuests } from '../domain/quests';
import { CloseBtn, Seg, Sheet } from '../components/common';
import { KindMark } from '../screens/Calendar';
import { useStore } from '../state/store';

type Draft = Omit<CalEvent, 'id'>;
type RepeatKey = 'none' | Repeat['every'];

/** Shows an event, or the form to create or edit one. Changes to a repeating event apply to every repeat. */
export function EventSheet({ id }: { id: number | 'new' }) {
  const { data, cal, gcfg, ui, setUi, actions } = useStore();
  const existing = id === 'new' ? undefined : cal.events.find((e) => e.id === id);
  const calName = existing?.g ? gcfg.calendars.find((c) => c.id === existing.g!.cal)?.name : undefined;
  const readOnly = !!existing?.g && gcfg.calendars.find((c) => c.id === existing.g!.cal)?.writable === false;
  const editing = id === 'new' || ui.eventMode === 'edit';
  const close = () => setUi({ eventSheet: null });
  if (id !== 'new' && !existing) return null;

  if (!editing && existing) {
    const e = existing;
    const same = e.start === e.end;
    const when = e.allDay
      ? (same ? weekdayDate(e.start) : weekdayDate(e.start) + ' – ' + weekdayDate(e.end)) + ' · all day'
      : weekdayDate(e.start) + ' ' + (e.startTime ?? '') + ' – ' + (same ? '' : weekdayDate(e.end) + ' ') + (e.endTime ?? '');
    const prep = linkedQuests(data.quests, e.id);
    const people = e.companions.map((cid) => data.companions.find((c) => c.id === cid)).filter((c) => !!c);
    return (
      <Sheet onClose={close} label={e.title}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 6 }}>
          <span style={{ flex: 1, display: 'inline-flex', alignItems: 'center', gap: 7 }} className="kicker"><KindMark kind="event" />Event</span>
          {!readOnly && <button className="btn btn-secondary" onClick={() => setUi({ eventMode: 'edit' })} style={{ minHeight: 40 }}><Icon n="pencil" size={15} />Edit</button>}
          <CloseBtn onClick={close} />
        </div>
        <h2 style={{ margin: '-4px 0 0', fontSize: 30, lineHeight: 1.12, textWrap: 'pretty' }}>{e.title}</h2>
        <div className="event-facts">
          <div><Icon n="calendar" size={16} /><span className="tnum">{when}</span></div>
          <div><Icon n="repeat" size={16} /><span>{e.g?.series ? 'Part of a repeating event in Google Calendar' : repeatText(e, weekdayDate)}</span></div>
          {e.g && <div><Icon n="calendar" size={16} /><span>Google Calendar{calName ? ' · ' + calName : ''}{e.g.series && e.g.link ? <> · <a href={e.g.link} target="_blank" rel="noreferrer">Change the whole series in Google</a></> : ''}</span></div>}
          {e.remind != null && <div><Icon n="bell" size={16} /><span>{remindText(e.remind, e.allDay)}</span></div>}
          {e.location && <div><Icon n="pin" size={16} /><span><a className="auto-link" href={mapsUrl(e.location)} target="_blank" rel="noreferrer noopener">{e.location}</a></span></div>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--q-rule)', paddingTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 4 }}>
            <h3 style={{ flex: 1, fontSize: 21 }}>Preparation</h3>
            <button className="btn btn-secondary" style={{ minHeight: 38 }} onClick={() => actions.addPrepQuest(e.id)}><Icon n="plus" size={14} />Add a quest for this</button>
          </div>
          {prep.map((q) => (
            <button key={q.id} className="row-btn" onClick={() => { close(); actions.openQuest(q.id); }} style={{ gap: 10, minHeight: 44, padding: '6px 0' }}>
              <span className={'checkbox' + (q.status === 'done' ? ' on' : '')} style={{ width: 18, height: 18, flex: 'none' }}>{q.status === 'done' && <Icon n="check" size={12} stroke={2.4} />}</span>
              <span className="heading" style={{ flex: 1, minWidth: 0, fontSize: 17, textDecoration: q.status === 'done' ? 'line-through' : 'none' }}>{q.title}</span>
              {q.due && <span className="muted tnum" style={{ fontSize: 12 }}>{weekdayDate(q.due)}</span>}
            </button>
          ))}
          {!prep.length && <p className="muted" style={{ margin: 0, fontStyle: 'italic', fontSize: 14 }}>No quests yet. One is due the day before by default.</p>}
        </div>
        {people.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <span className="label" style={{ marginRight: 4 }}>With</span>
            {people.map((c) => (
              <button key={c!.id} className="chip" onClick={() => { close(); actions.goGlossary('companion:' + c!.id); }} style={{ minHeight: 34, padding: '2px 10px', fontSize: 15 }}>
                <Icon n="users" size={13} />{c!.name}
              </button>
            ))}
          </div>
        )}
        {e.notes && <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 15, borderTop: '1px solid var(--q-rule)', paddingTop: 12 }}><LinkText text={e.notes} /></p>}
      </Sheet>
    );
  }
  return <EventForm existing={existing} />;
}

/** An optional reminder. Choosing one asks the browser for permission to notify, which has to come from a tap. */
function RemindField({ value, allDay, set }: { value: number | null | undefined; allDay: boolean; set: (v: number | null) => void }) {
  const { gcfg } = useStore();
  const [perm, setPerm] = useState(notifyState);
  const list = allDay ? REMIND_ALL_DAY : REMIND_TIMED;
  const options = value != null && !list.includes(value) ? [...list, value].sort((a, b) => a - b) : list;
  return (
    <div className="field"><label htmlFor="ev-rem">Reminder (optional)</label>
      <select id="ev-rem" className="input" value={value ?? ''} style={{ minHeight: 44 }}
        onChange={(ev) => { const v = ev.target.value; set(v === '' ? null : Number(v)); if (v !== '') void askToNotify().then(setPerm); }}>
        <option value="">None</option>
        {options.map((m) => <option key={m} value={m}>{remindText(m, allDay)}</option>)}
      </select>
      {value != null && <span className="muted" style={{ fontSize: 12 }}>
        {perm === 'denied' ? 'This browser blocks notifications from Questlog, so it only shows inside the app. ' : ''}
        {gcfg.on ? 'Google Calendar reminds you too, also when Questlog is closed.' : 'It can only go off while Questlog is open; otherwise you see it when you next open the app. Connect Google Calendar in Settings to be reminded when it is closed.'}
      </span>}
    </div>
  );
}

function EventForm({ existing }: { existing?: CalEvent }) {
  const { data, ui, setUi, actions } = useStore();
  const [e, setE] = useState<Draft>(() => existing ?? {
    title: '', start: ui.calDay, end: ui.calDay, allDay: false, startTime: '09:00', endTime: '10:00',
    repeat: null, location: '', notes: '', companions: [],
  });
  const set = (patch: Partial<Draft>) => setE((cur) => {
    const next = { ...cur, ...patch };
    // "10 minutes before" means nothing on an all-day event, and the other way round.
    if (patch.allDay !== undefined && patch.allDay !== cur.allDay && cur.remind != null) next.remind = patch.allDay ? REMIND_ALL_DAY[1] : REMIND_TIMED[1];
    // Moving the start time moves the end by the same amount, keeping the length (not the other way round).
    if (patch.startTime && cur.startTime && !cur.allDay && patch.endTime === undefined && next.startTime && next.endTime) {
      const shift = toMinutes(next.startTime) - toMinutes(cur.startTime);
      const end = toMinutes(next.endTime) + shift + dayDiff(next.end, next.start) * 1440;
      const total = Math.max(0, end);
      next.end = addDays(next.start, Math.floor(total / 1440));
      next.endTime = fromMinutes(total % 1440);
    }
    if (next.end < next.start) next.end = next.start;
    return next;
  });
  const repeatKey: RepeatKey = e.repeat?.every ?? 'none';
  const setRepeat = (k: RepeatKey) => set({ repeat: k === 'none' ? null : { every: k, interval: e.repeat?.interval ?? 1, until: e.repeat?.until } });
  const timeOk = e.allDay || e.start < e.end || (e.startTime ?? '') <= (e.endTime ?? '');
  const valid = e.title.trim() && timeOk;
  const close = () => (existing ? setUi({ eventMode: 'view' }) : setUi({ eventSheet: null }));
  const save = () => {
    if (!valid) return;
    const clean: Draft = { ...e, title: e.title.trim(), startTime: e.allDay ? undefined : e.startTime, endTime: e.allDay ? undefined : e.endTime };
    if (existing) { actions.updateEvent(existing.id, clean); setUi({ eventMode: 'view', calDay: clean.start }); }
    else actions.createEvent(clean);
  };
  const remove = () => existing && actions.confirm({
    title: 'Delete this event?',
    body: '“' + existing.title + '”' + (existing.repeat ? ' and every repeat of it' : '') + ' will be removed from your calendar.',
    confirmLabel: 'Delete event',
    onConfirm: () => actions.deleteEvent(existing.id),
  });

  return (
    <Sheet onClose={() => setUi({ eventSheet: null })} label={existing ? 'Edit event' : 'New event'}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 6 }}>
        <h3 style={{ flex: 1, fontSize: 26 }}>{existing ? 'Edit event' : 'New event'}</h3>
        <CloseBtn onClick={() => setUi({ eventSheet: null })} />
      </div>
      <input className="title-input" value={e.title} onChange={(ev) => set({ title: ev.target.value })} placeholder="Add a title" aria-label="Title" autoFocus={!existing} />
      <label className="toggle-row">
        <input type="checkbox" checked={e.allDay} onChange={(ev) => set({ allDay: ev.target.checked })} />
        <span>All day</span>
      </label>
      <div className="two-col">
        <div className="field"><label htmlFor="ev-start">Starts</label><input id="ev-start" className="input" type="date" value={e.start} onChange={(ev) => ev.target.value && set({ start: ev.target.value })} style={{ minHeight: 44 }} /></div>
        {!e.allDay && <div className="field"><label htmlFor="ev-st">at</label><input id="ev-st" className="input" type="time" value={e.startTime ?? ''} onChange={(ev) => set({ startTime: ev.target.value })} style={{ minHeight: 44 }} /></div>}
      </div>
      <div className="two-col">
        <div className="field"><label htmlFor="ev-end">Ends</label><input id="ev-end" className="input" type="date" value={e.end} min={e.start} onChange={(ev) => ev.target.value && set({ end: ev.target.value })} style={{ minHeight: 44 }} /></div>
        {!e.allDay && <div className="field"><label htmlFor="ev-et">at</label><input id="ev-et" className="input" type="time" value={e.endTime ?? ''} onChange={(ev) => set({ endTime: ev.target.value })} style={{ minHeight: 44 }} /></div>}
      </div>
      {!timeOk && <p style={{ margin: '-6px 0 0', fontSize: 12, color: 'var(--q-wax)' }}>The event ends before it starts.</p>}
      {!existing?.g?.series && <div className="field"><label>Repeats</label>
        <Seg<RepeatKey> name="ev-repeat" value={repeatKey} onChange={setRepeat} style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', width: '100%' }}
          optStyle={{ justifyContent: 'center', minHeight: 40, padding: '6px 2px', fontSize: 13 }}
          options={[{ key: 'none', label: 'No' }, { key: 'daily', label: 'Daily' }, { key: 'weekly', label: 'Weekly' }, { key: 'monthly', label: 'Monthly' }, { key: 'yearly', label: 'Yearly' }]} />
      </div>}
      {e.repeat && (
        <div className="two-col">
          <div className="field"><label htmlFor="ev-int">Every</label>
            <select id="ev-int" className="input" value={e.repeat.interval} onChange={(ev) => set({ repeat: { ...e.repeat!, interval: Number(ev.target.value) } })} style={{ minHeight: 44 }}>
              {[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n === 1 ? 'Every ' : 'Every ' + n + ' '}{{ daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[e.repeat!.every]}{n > 1 ? 's' : ''}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="ev-until">Until (optional)</label><input id="ev-until" className="input" type="date" value={e.repeat.until ?? ''} min={e.start} onChange={(ev) => set({ repeat: { ...e.repeat!, until: ev.target.value || undefined } })} style={{ minHeight: 44 }} /></div>
        </div>
      )}
      {existing?.repeat && <p className="muted" style={{ margin: '-6px 0 0', fontSize: 12 }}>Changes apply to every repeat.</p>}
      {existing?.g?.series && <p className="muted" style={{ margin: '-6px 0 0', fontSize: 12 }}>Changes apply to this occurrence only.</p>}
      <RemindField value={e.remind} allDay={e.allDay} set={(remind) => set({ remind })} />
      <div className="field"><label htmlFor="ev-loc">Location</label><input id="ev-loc" className="input" value={e.location} onChange={(ev) => set({ location: ev.target.value })} placeholder="Add a place" style={{ minHeight: 44 }} /></div>
      {data.companions.length > 0 && (
        <div className="field"><label>Companions</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {data.companions.map((c) => {
              const on = e.companions.includes(c.id);
              return (
                <button key={c.id} className="chip" aria-pressed={on} onClick={() => set({ companions: on ? e.companions.filter((x) => x !== c.id) : [...e.companions, c.id] })} style={{ minHeight: 38, padding: '4px 10px', fontSize: 15 }}>
                  {on && <Icon n="check" size={13} stroke={2.2} />}{c.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="field"><label htmlFor="ev-notes">Notes</label><textarea id="ev-notes" className="input" value={e.notes} onChange={(ev) => set({ notes: ev.target.value })} style={{ minHeight: 70, fontSize: 14 }} /></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {existing && <button className="danger-btn" onClick={remove}>Delete</button>}
        <span style={{ flex: 1 }} />
        <button className="btn btn-secondary" onClick={close} style={{ minHeight: 44 }}>Cancel</button>
        <button className="btn btn-primary inked" onClick={save} disabled={!valid} style={{ minHeight: 44 }}>{existing ? 'Save' : 'Add event'}</button>
      </div>
    </Sheet>
  );
}
