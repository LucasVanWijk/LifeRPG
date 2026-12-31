// System notifications for reminders. There is no server to push from, so they only come while the app is running.
const SEEN_KEY = 'questlog:remindedTo';
/** How far back a reminder missed while the app was closed is still worth showing. */
const LOOK_BACK = 7 * 86_400_000;

export type NotifyState = 'granted' | 'denied' | 'default' | 'unsupported';
export const notifyState = (): NotifyState => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

/** Asks for permission if that hasn't been settled yet. Call it from a tap. */
export async function askToNotify(): Promise<NotifyState> {
  if (notifyState() !== 'default') return notifyState();
  try { return await Notification.requestPermission(); } catch { return notifyState(); }
}

export async function notify(title: string, body: string, tag: string) {
  if (notifyState() !== 'granted') return;
  const opts = { body, tag, icon: './icon-192.png' };
  try {
    // Android only allows notifications through the service worker.
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, opts); else new Notification(title, opts);
  } catch { /* the message inside the app is still shown */ }
}

/** The moment up to which reminders were already shown on this device; `now` the first time. */
export function remindedTo(now: number): number {
  try { const v = Number(localStorage.getItem(SEEN_KEY)); return v > 0 ? Math.max(Math.min(v, now), now - LOOK_BACK) : now; } catch { return now; }
}
export function setRemindedTo(t: number) { try { localStorage.setItem(SEEN_KEY, String(t)); } catch { /* private mode */ } }
