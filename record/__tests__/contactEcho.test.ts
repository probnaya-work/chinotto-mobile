import { silkBounds, silkMesh, silkProjection, silkShape } from '../ui/silkField';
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

it('reconstructs the same silk geometry from received text, including paragraphs and punctuation', () => {
  expect(silkShape('Hace falta')).toEqual({ amplitude: 18.1, phase: .05 * 14 });
  expect(silkShape('Hace\nfalta…')).toEqual(silkShape('Hace falta'));
  expect(silkShape('…')).toEqual({ amplitude: 10, phase: 0 });
  expect(silkShape('Окно')).not.toEqual(silkShape('Окно открыто'));
});

it('fits the entire animated contour with a margin on both axes at every preview size', () => {
  for (const text of ['Проверка светлой темы', 'Я', '…', 'A long thought.\n\n'.repeat(50), 'wide'.repeat(300)]) {
    const bounds = silkBounds(silkShape(text));
    for (const aspect of [124 / 80, 174 / 112, 1, .6, 2.2]) {
      const scale = silkProjection(bounds, aspect);
      expect(scale * bounds.x / aspect).toBeLessThanOrEqual(.880001);
      expect(scale * bounds.y).toBeLessThanOrEqual(.880001);
    }
  }
});

it('keeps the complete surface on the simulator with fewer triangles than the device', () => {
  const hardware = silkMesh('Apple GPU');
  const software = silkMesh('Apple Software Renderer');
  expect(software.indices.length).toBeLessThan(hardware.indices.length);
  for (const mesh of [hardware, software]) {
    expect(mesh.vertices.slice(0, 2)).toEqual(new Float32Array([0, 0]));
    expect(mesh.vertices.slice(-2)).toEqual(new Float32Array([1, 1]));
    expect(mesh.indices.reduce((max, index) => Math.max(max, index), 0)).toBe(mesh.vertices.length / 2 - 1);
  }
});
