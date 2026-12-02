import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { rebuildLineContaining, rebuildLineIndex } from '../lineIndex';
import { migrate } from '../migrate';
import { createRecordStore } from '../store';

async function setup() {
  const db = openTestDb();
  await migrate(db);
  let time = Date.UTC(2026, 11, 2);
  const store = createRecordStore(db, { now: () => time++, newId: () => `moment-${time}` });
  const readIndex = () => db.getAllAsync<{ fragment_id: string; root_id: string; position: number; line_length: number }>(
    'SELECT * FROM line_index ORDER BY fragment_id',
  );
  return { db, store, readIndex };
}

it('joins branched lines with the same result as a full rebuild and leaves other lines untouched', async () => {
  const { db, store, readIndex } = await setup();
  try {
    const root = await store.capture({ body: 'Root' });
    const first = (await store.continueFrom(root.id, { body: 'First branch' }))!;
    const joining = await store.capture({ body: 'Root of the second line' });
    const left = (await store.continueFrom(joining.id, { body: 'Left' }))!;
    const right = (await store.continueFrom(joining.id, { body: 'Right' }))!;
    const unrelated = await store.capture({ body: 'Other line' });
    await store.continueFrom(unrelated.id, { body: 'Other branch' });
    await db.execAsync(`CREATE TEMP TABLE writes (fragment_id TEXT);
      CREATE TEMP TRIGGER audit_line_write AFTER INSERT ON line_index
      BEGIN INSERT INTO writes VALUES (NEW.fragment_id); END;`);

    expect(await store.linkContinuation(first.id, joining.id)).toBe(true);
    const touched = await db.getAllAsync<{ fragment_id: string }>('SELECT * FROM writes');
    expect(touched.map((row) => row.fragment_id).sort()).toEqual([root, first, joining, left, right].map((m) => m.id).sort());
    const incremental = await readIndex();
    expect(incremental.filter((row) => row.root_id === root.id).map((row) => row.line_length)).toEqual([5, 5, 5, 5, 5]);

    await rebuildLineIndex(db);
    expect(await readIndex()).toEqual(incremental);
  } finally { db.close(); }
});

it('removes stale index rows for a rootless cycle without touching unrelated lines', async () => {
  const { db, store, readIndex } = await setup();
  try {
    const a = await store.capture({ body: 'A' });
    const b = (await store.continueFrom(a.id, { body: 'B' }))!;
    const other = await store.capture({ body: 'Other root' });
    await store.continueFrom(other.id, { body: 'Other child' });
    const unaffected = (await readIndex()).filter((row) => row.root_id === other.id);
    await db.withTransactionAsync(async () => {
      await db.runAsync(`INSERT INTO continuations (fragment_id, continues_id, linked_at, origin)
        VALUES (?, ?, ?, 'explicit')`, a.id, b.id, new Date().toISOString());
      await rebuildLineContaining(db, a.id);
    });
    expect(await readIndex()).toEqual(unaffected);
  } finally { db.close(); }
});
