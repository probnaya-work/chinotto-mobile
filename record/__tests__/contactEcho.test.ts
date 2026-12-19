import { contourLayers } from '../ui/ThoughtEcho';
import { migrate } from '../migrate';
import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { createRecordStore } from '../store';
import { ensureIncomingSyncFragment, storeReceivedSource } from '../syncStorage';

it('reproduces a thought contour for an independent copy and preserves short and long inputs', () => {
  const single = contourLayers('Оставь окно открытым.');
  expect(single.flat()).toHaveLength(57);
  expect(contourLayers('Оставь окно открытым.')).toEqual(single);
  expect(contourLayers('Оставь окно открытым.\n\nУтром я услышал дождь.')).not.toEqual(single);
  expect(contourLayers('…').flat().join('')).not.toMatch(/NaN|Infinity/);
});

it('keeps the sender with the independent local copy without attributing old records', async () => {
  const db = openTestDb();
  try {
    await migrate(db);
    const store = createRecordStore(db);
    for (const id of ['copy', 'legacy']) {
      await ensureIncomingSyncFragment(db, id, 'Rain again.', '2026-12-19T10:00:00Z');
    }
    const ingest = (id: string) => storeReceivedSource(db, id, 'Rain again.', '2026-12-19T10:00:00Z', 'Alex');
    expect(await ingest('copy')).toBe(true);
    expect(await ingest('copy')).toBe(false);
    await db.runAsync('INSERT INTO firestore_ingest_suppressed_ids VALUES (?, ?)', 'removed', '2026-12-19T11:00:00Z');
    expect(await ingest('removed')).toBe(false);
    await db.runAsync('UPDATE fragments SET body = ? WHERE id = ?', 'My edit.', 'copy');
    const rows = await store.loadRecord();
    expect(rows.find(r => r.id === 'copy')).toMatchObject({ receivedFrom: 'Alex', body: 'My edit.' });
    expect(rows.find(r => r.id === 'legacy')?.receivedFrom).toBeUndefined();
  } finally { db.close(); }
});
