import { describe, expect, it } from 'vitest';
import type { Data } from './domain/model';
import { emptyData } from './domain/model';
import { syncFileOnce, type FileIo } from './filesync';

const note = (id: number, updated: number, title = 'n' + id) => ({ id, title, updated }) as unknown as Data['notes'][number];
const log = (...notes: Data['notes']): Data => ({ ...emptyData(), notes });
const file = (text = '', modified = 1) => {
  const f = { text, modified, writes: 0 };
  const io: FileIo = { async read() { return { text: f.text, modified: f.modified }; }, async write(t) { f.text = t; f.writes++; return ++f.modified; } };
  return { f, io };
};
const ids = (d: Data) => d.notes.map((n) => n.id).sort();

describe('sync through a file', () => {
  it('fills a new, empty file', async () => {
    const { f, io } = file();
    const r = await syncFileOnce(io, log(note(1, 10)), false, 0);
    expect(r.wrote).toBe(true);
    expect(ids(JSON.parse(f.text))).toEqual([1]);
  });

  it('merges two devices, whoever writes first', async () => {
    const { f, io } = file();
    const a = log(note(1, 10)), b = log(note(2, 20));
    const ra = await syncFileOnce(io, a, true, 0);
    const rb = await syncFileOnce(io, b, true, 0);
    expect(ids(rb.data)).toEqual([1, 2]);
    const again = await syncFileOnce(io, ra.data, false, ra.modified);
    expect(ids(again.data)).toEqual([1, 2]);
    expect(ids(JSON.parse(f.text))).toEqual([1, 2]);
  });

  it('leaves the file alone when nothing is new on either side', async () => {
    const { f, io } = file(JSON.stringify(log(note(1, 10))), 5);
    const local = log(note(1, 10));
    const r = await syncFileOnce(io, local, false, 5);
    expect(r).toMatchObject({ wrote: false });
    expect(r.data).toBe(local);
    expect(f.writes).toBe(0);
  });

  it('stops writing once both devices have everything', async () => {
    const { f, io } = file();
    let a = log(note(1, 10)), b = log(note(2, 20)), sa = 0, sb = 0;
    for (let i = 0; i < 6; i++) {
      const ra = await syncFileOnce(io, a, i === 0, sa); a = ra.data; sa = ra.modified;
      const rb = await syncFileOnce(io, b, i === 0, sb); b = rb.data; sb = rb.modified;
    }
    expect([ids(a), ids(b)]).toEqual([[1, 2], [1, 2]]);
    expect(f.writes).toBe(2);
  });

  it('never overwrites something that is not a Questlog save', async () => {
    for (const text of ['{"quests":[', '{"holiday":"photos"}']) {
      const { f, io } = file(text, 5);
      await expect(syncFileOnce(io, log(note(1, 10)), true, 0)).rejects.toThrow(/left alone/);
      expect(f.text).toBe(text);
    }
  });

  it('reads again when the file is replaced while merging', async () => {
    const { f, io } = file(JSON.stringify(log(note(2, 20))), 5);
    let reads = 0;
    const racing: FileIo = { ...io, async read() { if (++reads === 2) { f.text = JSON.stringify(log(note(2, 20), note(3, 30))); f.modified = 9; } return io.read(); } };
    const r = await syncFileOnce(racing, log(note(1, 10)), true, 0);
    expect(ids(r.data)).toEqual([1, 2, 3]);
  });
});
