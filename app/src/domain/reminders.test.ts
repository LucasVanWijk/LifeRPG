import { describe, expect, it } from 'vitest';
import type { CalEvent } from './model';
import { dueReminders, remindText } from './reminders';

const ev = (p: Partial<CalEvent>): CalEvent => ({ id: 1, title: 'Dentist', start: '2026-11-10', end: '2026-11-10', allDay: false, startTime: '15:00', endTime: '16:00', location: '', notes: '', repeat: null, companions: [], ...p } as CalEvent);
const t = (d: string, h: number, m = 0) => { const [y, mo, day] = d.split('-').map(Number); return new Date(y, mo - 1, day, h, m).getTime(); };
const days = (e: CalEvent, a: number, b: number) => dueReminders([e], a, b).map((d) => d.day);

describe('reminders', () => {
  it('go off once, in the interval that contains their moment', () => {
    const e = ev({ remind: 30 });
    expect(days(e, t('2026-11-10', 14, 0), t('2026-11-10', 14, 29))).toEqual([]);
    expect(days(e, t('2026-11-10', 14, 29), t('2026-11-10', 14, 30))).toEqual(['2026-11-10']);
    expect(days(e, t('2026-11-10', 14, 30), t('2026-11-10', 15, 0))).toEqual([]);
  });

  it('are optional', () => {
    for (const remind of [undefined, null]) expect(days(ev({ remind }), t('2026-11-01', 0), t('2026-11-10', 15, 30))).toEqual([]);
  });

  it('are shown late while the event is still on, and dropped once it is over', () => {
    const e = ev({ remind: 60 });
    expect(days(e, t('2026-11-09', 0), t('2026-11-10', 15, 30))).toEqual(['2026-11-10']);
    expect(days(e, t('2026-11-09', 0), t('2026-11-10', 17))).toEqual([]);
  });

  it('count back from midnight for all-day events, also several days ahead', () => {
    const e = ev({ allDay: true, startTime: undefined, endTime: undefined, remind: 360 });
    expect(days(e, t('2026-11-09', 17, 59), t('2026-11-09', 18))).toEqual(['2026-11-10']);
    expect(days({ ...e, remind: 6 * 1440 + 900 }, t('2026-11-03', 8, 59), t('2026-11-03', 9))).toEqual(['2026-11-10']);
  });

  it('go off for every occurrence of a repeating event', () => {
    const e = ev({ repeat: { every: 'weekly', interval: 1 }, remind: 0 });
    expect(days(e, t('2026-11-17', 14), t('2026-11-17', 15))).toEqual(['2026-11-17']);
    expect(days(e, t('2026-11-18', 14), t('2026-11-18', 15))).toEqual([]);
  });

  it('go off once for an event over several days, on its first', () => {
    const e = ev({ end: '2026-11-12', remind: 0 });
    expect(days(e, t('2026-11-10', 14), t('2026-11-12', 12))).toEqual(['2026-11-10']);
    expect(days(e, t('2026-11-11', 0), t('2026-11-12', 12))).toEqual([]);
  });

  it('read plainly', () => {
    expect([0, 10, 60, 120, 1440].map((m) => remindText(m, false))).toEqual(['When it starts', '10 minutes before', '1 hour before', '2 hours before', '1 day before']);
    expect([360, 900, 6 * 1440 + 900].map((m) => remindText(m, true))).toEqual(['The day before at 18:00', 'The day before at 09:00', 'A week before at 09:00']);
  });
});
