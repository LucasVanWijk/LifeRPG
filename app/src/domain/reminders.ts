// Event reminders: which ones came due between two moments.
import { addDays, isoDay, parseDay } from './dates';
import { eventItems } from './calendar';
import type { CalEvent } from './model';

/** Choices in minutes before the start; for all-day events, before midnight at the start of the day. */
export const REMIND_TIMED = [0, 10, 30, 60, 120, 1440];
export const REMIND_ALL_DAY = [360, 900, 6 * 1440 + 900];

const plural = (n: number, unit: string) => n + ' ' + unit + (n === 1 ? '' : 's');
export function remindText(min: number, allDay: boolean): string {
  if (allDay) {
    const days = Math.ceil(min / 1440), clock = (days * 1440 - min);
    const at = String(Math.floor(clock / 60)).padStart(2, '0') + ':' + String(clock % 60).padStart(2, '0');
    return (days === 0 ? 'On the day' : days === 1 ? 'The day before' : days === 7 ? 'A week before' : days + ' days before') + ' at ' + at;
  }
  if (min === 0) return 'When it starts';
  return (min % 1440 === 0 ? plural(min / 1440, 'day') : min % 60 === 0 ? plural(min / 60, 'hour') : plural(min, 'minute')) + ' before';
}

export interface Due { key: string; event: CalEvent; /** Day this occurrence starts. */ day: string; at: number }

/**
 * Reminders that went off after `from` and no later than `to` (epoch ms), oldest first.
 * One whose event is already over is left out: it would only be noise after a long absence.
 */
export function dueReminders(events: CalEvent[], from: number, to: number): Due[] {
  const out: Due[] = [];
  for (const e of events) {
    if (e.remind == null) continue;
    const first = isoDay(new Date(from)), last = addDays(isoDay(new Date(to)), Math.ceil(e.remind / 1440) + 1);
    for (const it of eventItems(e, first, last)) {
      if (it.span && it.span.day !== 1) continue;
      const [h, m] = e.allDay ? [0, 0] : (e.startTime ?? '00:00').split(':').map(Number);
      const start = parseDay(it.date);
      const starts = new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m).getTime();
      const length = parseDay(e.end).getTime() - parseDay(e.start).getTime();
      const lastDay = new Date(start.getTime() + length);
      const [eh, em] = e.allDay ? [24, 0] : (e.endTime ?? e.startTime ?? '00:00').split(':').map(Number);
      const ends = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate(), eh, em).getTime();
      // Minutes are taken off the wall clock, so "at 09:00" stays 09:00 when the clocks change.
      const s = new Date(starts);
      const at = new Date(s.getFullYear(), s.getMonth(), s.getDate(), s.getHours(), s.getMinutes() - e.remind).getTime();
      if (at > from && at <= to && Math.max(ends, starts + 15 * 60_000) >= to) out.push({ key: e.id + ':' + it.date, event: e, day: it.date, at });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
