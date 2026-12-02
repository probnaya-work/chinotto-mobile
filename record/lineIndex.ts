/**
 * The derived index that lets a Line be ordered without walking edges.
 *
 * `line_index` is a pure function of `continuations` and holds nothing a person decided, so
 * it may be dropped and rebuilt at any time. It exists only so the record can ask "is this
 * moment part of a line, and how long is it" without a recursive query per row at fifty
 * thousand fragments.
 *
 * `continuations.fragment_id` is a primary key, so each fragment continues at most one
 * earlier fragment. Multiple devices can continue the same parent; all branches belong
 * to its Line. The walk guards against a cycle: a corrupted edge set must not hang the app.
 */

import type { RecordDb } from './db';

type Edge = { fragment_id: string; continues_id: string };
type LineRow = { id: string; root: string; position: number; length: number };
// Four bound parameters per row. Stay below the historical SQLite limit of 999.
const BATCH_SIZE = 200;

function lineRows(edges: Edge[]): LineRow[] {
  // later -> earlier, and the reverse
  const continues = new Map<string, string>();
  const continuedBy = new Map<string, string[]>();
  for (const e of edges) {
    continues.set(e.fragment_id, e.continues_id);
    const children = continuedBy.get(e.continues_id) ?? [];
    children.push(e.fragment_id);
    continuedBy.set(e.continues_id, children);
  }

  // A root is anything that continues nothing but is continued by something.
  const roots: string[] = [];
  for (const id of continuedBy.keys()) {
    if (!continues.has(id)) roots.push(id);
  }

  const rows: LineRow[] = [];
  const placed = new Set<string>();
  for (const children of continuedBy.values()) children.sort();
  roots.sort();

  for (const root of roots) {
    const chain: string[] = [];
    const stack = [root];
    // Two offline devices may both continue the same moment. Both belong to its Line.
    while (stack.length) {
      const cursor = stack.pop()!;
      if (placed.has(cursor)) continue;
      chain.push(cursor);
      placed.add(cursor);
      const children = continuedBy.get(cursor);
      if (children) {
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
    }
    chain.forEach((id, position) => {
      rows.push({ id, root, position, length: chain.length });
    });
  }
  return rows;
}

async function writeRows(db: RecordDb, rows: LineRow[]): Promise<void> {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    await db.runAsync(
      `INSERT OR REPLACE INTO line_index (fragment_id, root_id, position, line_length)
       VALUES ${batch.map(() => '(?, ?, ?, ?)').join(', ')}`,
      ...batch.flatMap((row) => [row.id, row.root, row.position, row.length])
    );
  }
}

/** Full rebuild for operations that can replace or remove edges across many lines. */
export async function rebuildLineIndex(db: RecordDb): Promise<void> {
  const edges = await db.getAllAsync<Edge>('SELECT fragment_id, continues_id FROM continuations');
  await db.execAsync('DELETE FROM line_index');
  await writeRows(db, lineRows(edges));
}

/** Refresh one connected component after adding an edge, inside its write transaction. */
export async function rebuildLineContaining(db: RecordDb, fragmentId: string): Promise<void> {
  // Both directions use the continuations indexes. UNION deduplicates visits, including cycles.
  const edges = await db.getAllAsync<Edge>(
    `WITH RECURSIVE affected(id) AS (
       SELECT ?
       UNION
       SELECT edge.continues_id FROM affected JOIN continuations edge ON edge.fragment_id = affected.id
       UNION
       SELECT edge.fragment_id FROM affected JOIN continuations edge ON edge.continues_id = affected.id
     )
     SELECT edge.fragment_id, edge.continues_id
     FROM affected JOIN continuations edge ON edge.fragment_id = affected.id`,
    fragmentId
  );
  const rows = lineRows(edges);
  const staleIds = new Set([fragmentId]);
  for (const edge of edges) {
    staleIds.add(edge.fragment_id);
    staleIds.add(edge.continues_id);
  }
  for (const row of rows) staleIds.delete(row.id);
  // A rootless cycle produces no rows, just as a full rebuild would. Clear its old entries.
  const stale = [...staleIds];
  for (let i = 0; i < stale.length; i += BATCH_SIZE) {
    const batch = stale.slice(i, i + BATCH_SIZE);
    await db.runAsync(`DELETE FROM line_index WHERE fragment_id IN (${batch.map(() => '?').join(', ')})`, ...batch);
  }
  await writeRows(db, rows);
}

/** The root of the line a fragment belongs to, or null when it stands alone. */
export async function lineRootOf(db: RecordDb, fragmentId: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ root_id: string }>(
    'SELECT root_id FROM line_index WHERE fragment_id = ?',
    fragmentId
  );
  return row?.root_id ?? null;
}
