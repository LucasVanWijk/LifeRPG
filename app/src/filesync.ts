// Sync through one file on this computer, meant for a folder that Proton Drive (or any other cloud drive's app) keeps in sync.
// The browser only lets a page keep using a file after the person picked it, and may ask again in a later visit.
import { todayISO } from './domain/dates';
import { mergeData } from './domain/merge';
import { migrate } from './domain/migrate';
import type { Data } from './domain/model';
import { payload } from './sync';

export const FILE_NAME = 'questlog-sync.json';

type Permission = 'granted' | 'denied' | 'prompt';
type Handle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<Permission>;
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<Permission>;
};
interface Pickers {
  showOpenFilePicker?: (o: object) => Promise<Handle[]>;
  showSaveFilePicker?: (o: object) => Promise<Handle>;
}
const pickers = () => window as unknown as Pickers;
const TYPES = [{ description: 'Questlog sync file', accept: { 'application/json': ['.json'] } }];

export const fileSyncSupported = () => typeof window !== 'undefined' && !!pickers().showOpenFilePicker && !!pickers().showSaveFilePicker;

// ── The chosen file, remembered per browser (a file handle can only be kept in IndexedDB) ──

const store = <T>(mode: IDBTransactionMode, job: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, fail) => {
  const open = indexedDB.open('questlog-files', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('handles');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => {
    const db = open.result, tx = db.transaction('handles', mode), req = job(tx.objectStore('handles'));
    tx.oncomplete = () => { db.close(); ok(req.result); };
    tx.onerror = () => { db.close(); fail(tx.error); };
  };
});
export const loadHandle = async (): Promise<Handle | null> => { try { return (await store<Handle | undefined>('readonly', (s) => s.get('sync'))) ?? null; } catch { return null; } };
const saveHandle = (h: Handle) => store('readwrite', (s) => s.put(h, 'sync'));
export const forgetHandle = async () => { forgetState(); try { await store('readwrite', (s) => s.delete('sync')); } catch { /* nothing stored */ } };

/** Lets the person choose the file: an existing one, or a new one. Null when they cancel. */
export async function pickFile(kind: 'new' | 'existing'): Promise<Handle | null> {
  try {
    const h = kind === 'new'
      ? await pickers().showSaveFilePicker!({ suggestedName: FILE_NAME, types: TYPES })
      : (await pickers().showOpenFilePicker!({ types: TYPES, multiple: false }))[0];
    forgetState();
    await saveHandle(h);
    return h;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
}

/** Whether the file can be used now. Asking for it needs a tap. */
export async function allowed(h: Handle, ask: boolean): Promise<boolean> {
  if (!h.queryPermission || await h.queryPermission({ mode: 'readwrite' }) === 'granted') return true;
  return ask && await h.requestPermission?.({ mode: 'readwrite' }) === 'granted';
}

// ── What this browser last saw of the file, and whether it still has edits to write ──

const SEEN = 'questlog:fileSeen', DIRTY = 'questlog:fileDirty', AT = 'questlog:fileAt';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };
export const fileDirty = () => get(DIRTY) === '1';
export const setFileDirty = (on: boolean) => put(DIRTY, on ? '1' : null);
export const fileSyncedAt = () => get(AT) ?? undefined;
export const fileSeen = () => Number(get(SEEN) ?? 0);
export const recordFile = (modified: number) => { put(SEEN, String(modified)); put(AT, new Date().toISOString()); };
const forgetState = () => { put(SEEN, null); put(DIRTY, null); put(AT, null); };

// ── One round ──

export interface FileIo { read: () => Promise<{ text: string; modified: number }>; write: (text: string) => Promise<number> }
export const handleIo = (h: Handle): FileIo => ({
  async read() { const f = await h.getFile(); return { text: await f.text(), modified: f.lastModified }; },
  async write(text) {
    // The browser writes to a temporary file and swaps it in on close, so a crash halfway can't leave half a save.
    const w = await h.createWritable();
    await w.write(text);
    await w.close();
    return (await h.getFile()).lastModified;
  },
});

/** Whether two logs hold the same things, whatever their order. The guild's clock runs by itself, so only its payments count. */
export function sameContent(a: Data, b: Data): boolean {
  const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, canon(x)])) : v;
  const list = <T,>(xs: T[], key: (x: T) => string) => [...xs].sort((x, y) => (key(x) < key(y) ? -1 : 1));
  const id = (x: { id: number | string }) => String(x.id);
  const view = (d: Data) => JSON.stringify(canon([
    list(d.quests, id), list(d.habits, id), list(d.companions, id), list(d.tomes, id), list(d.notes, id), list(d.events, id),
    d.camps, d.profile, list(d.tombstones, (t) => t.key), d.guild ? [d.guild.seed, d.guild.founded, d.guild.ledger.map((e) => e.key).sort()] : null,
  ]));
  return view(a) === view(b);
}

/**
 * Merges the file into the log when it changed since `seen`, and writes the result back when it holds something the file doesn't.
 * A file that isn't a Questlog save is never overwritten. `data` is the same object as `local` when nothing came in.
 */
export async function syncFileOnce(io: FileIo, local: Data, dirty: boolean, seen: number, now = Date.now()): Promise<{ data: Data; modified: number; wrote: boolean }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const f = await io.read();
    const empty = !f.text.trim();
    const newer = f.modified !== seen;
    if (!empty && !newer && !dirty) return { data: local, modified: f.modified, wrote: false };
    let data = local;
    if (!empty && newer) {
      let theirs: Data | null = null;
      try { theirs = migrate(JSON.parse(f.text), todayISO()); } catch { theirs = null; }
      if (!theirs) throw new Error("That file isn't a Questlog save, so it was left alone. If your drive is still downloading it, try again in a moment.");
      data = mergeData(local, theirs, now);
      // Two devices that both wrote back after every merge would keep each other busy for ever.
      if (sameContent(data, theirs)) return { data: sameContent(data, local) ? local : data, modified: f.modified, wrote: false };
    }
    // The drive's app may have replaced the file meanwhile: read it again rather than overwrite what another device sent.
    if ((await io.read()).modified !== f.modified) continue;
    return { data, modified: await io.write(payload(data)), wrote: true };
  }
  throw new Error('The file keeps changing. Questlog tries again in a few minutes.');
}
