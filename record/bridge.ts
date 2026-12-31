/**
 * Temporary compatibility boundary between the Record and legacy `entries`.
 *
 * The Record is canonical on this phone. `entries` survives only because the deployed
 * Firestore protocol and the desktop app's own bridge both speak it, and neither can be
 * changed from here. This module is the whole of that compatibility surface, and it is meant
 * to be deleted.
 *
 * ## The one rule
 *
 * The legacy model is `{ id, text, created_at }`. It cannot express a Line, a correction
 * history, retained audio or an encounter. So the bridge **degrades** — it sends the parts
 * that fit and leaves the rest behind — and never **fabricates**: it does not invent a
 * capture method it was not told, does not flatten two dated moments into one entry with
 * appended text, and does not synthesise revisions from a text change arriving over sync.
 *
 * ## Loops
 *
 * Both directions are keyed on the same id, which makes the id the idempotency token:
 *
 *   * a fragment mirrored out keeps its id, so when that row comes back through ingest it
 *     finds the fragment already there and does nothing;
 *   * an entry projected in keeps its id, so mirroring it back out writes the same row.
 *
 * Record metadata now travels separately through `syncStorage.ts` and `docs/record-sync.md`.
 * This bridge still projects only the legacy shape.
 *
 * ## What this legacy projection cannot carry
 *
 * | Omitted from this projection | Because |
 * |---|---|
 * | retained audio | the protocol has no blob path, and the audio is the canonical source |
 * | encounters, `url_key`, selected text | no columns; re-derived locally on each device |
 * | `continuations` | metadata carries the edge; the child remains a separate entry |
 * | `fragment_revisions` | carried by the additive Record metadata channel |
 * | holds, traces, judgements, returns | decisions and caches, not material |
 */

import { eraseRemovedContent, finishAudioErasure } from './erasure';
import { NOT_BLANK } from './migrate';
import { serializeRecordWrite, type RecordDb } from './db';
import { runSerializedDb } from '../storage/runSerializedDb';

export type LegacyEntryRow = {
  id: string;
  text: string;
  createdAt: string;
};

export type BridgeOptions = {
  now?: () => number;
  /** Enqueue for the existing sync engine. Omitted in tests and when sync is not configured. */
  enqueue?: (db: RecordDb, entry: LegacyEntryRow) => Promise<void>;
  /** Remove queued work for an id, ahead of a tombstone. */
  dequeue?: (db: RecordDb, id: string) => Promise<void>;
  /** Suppression + tombstone outbox, as the v1 delete path does it. */
  tombstone?: (db: RecordDb, id: string) => Promise<void>;
  /**
   * Deletes a recording whose removal has just become permanent. Called after the
   * transaction that erased its content has committed. See `record/erasure.ts`.
   */
  deleteAudio?: (relativePath: string) => boolean;
  /** Told which removals were published, so surfaces that show recent text can refresh. */
  onPublished?: (ids: string[]) => void;
};

const iso = (ms: number) => new Date(ms).toISOString();

export function createBridge(db: RecordDb, options: BridgeOptions = {}) {
  const now = options.now ?? (() => Date.now());

  /**
   * Mirrors one fragment into `entries` so the existing sync can carry it.
   *
   * Idempotent: mirroring twice updates the same row rather than creating a second one.
   *
   * A fragment with an empty body is skipped — a voice capture exists before its transcript
   * does, and the ingest path rejects empty text anyway. It is mirrored later, when there is
   * something to mirror.
   *
   * A Continue is mirrored as **its own entry**, with its own id and its own date. It is
   * never appended to the text of the moment it continues: that would rewrite something the
   * person wrote at a different time, and the Line would be unrecoverable afterwards.
   */
  async function mirrorFragment(fragmentId: string): Promise<boolean> {
    const row = await db.getFirstAsync<{
      body: string;
      captured_at: string;
      removed_at: string | null;
    }>('SELECT body, captured_at, removed_at FROM fragments WHERE id = ?', fragmentId);

    if (!row) return false;
    if (row.removed_at !== null) return false;
    if (!row.body || !row.body.trim()) return false;

    // Never resurrect something removed on another device.
    const suppressed = await db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM firestore_ingest_suppressed_ids WHERE id = ?',
      fragmentId
    );
    if ((suppressed?.n ?? 0) > 0) return false;

    const entry: LegacyEntryRow = {
      id: fragmentId,
      text: row.body,
      createdAt: row.captured_at,
    };

    await db.runAsync(
      `INSERT INTO entries (id, text, created_at) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET text = excluded.text`,
      entry.id,
      entry.text,
      entry.createdAt
    );

    if (options.dequeue) await options.dequeue(db, entry.id);
    if (options.enqueue) await options.enqueue(db, entry);
    return true;
  }

  /** Mirrors everything the Record holds that the legacy table has not seen. */
  async function mirrorCatchUp(limit = 500): Promise<number> {
    const rows = await db.getAllAsync<{ id: string }>(
      `SELECT f.id FROM fragments f
         LEFT JOIN entries e ON e.id = f.id
        WHERE f.removed_at IS NULL
          AND f.id NOT IN (SELECT id FROM firestore_ingest_suppressed_ids)
          AND ${NOT_BLANK('f.body')}
          AND (e.id IS NULL OR e.text <> TRIM(f.body))
        ORDER BY f.captured_at DESC
        LIMIT ?`,
      limit
    );
    let n = 0;
    for (const r of rows) {
      if (await mirrorFragment(r.id)) n += 1;
    }
    return n;
  }

  /**
   * Brings in everything that arrived over the wire and is not in the Record yet.
   *
   * The mirror image of `mirrorCatchUp`, and the other half of the transition: ingest
   * writes remote material into `entries`, because that is the protocol the deployed
   * Firestore contract and the desktop bridge both speak, and this is what carries it
   * across into the Record. Without it a device could send and never receive.
   *
   * A tombstoned entry is not projected — a row that has been removed elsewhere is not new
   * material — and neither is one whose fragment was removed here, which would resurrect it.
   */
  async function projectCatchUp(limit = 500): Promise<{ created: number; conflicts: number }> {
    const rows = await db.getAllAsync<LegacyEntryRow & { has_fragment: number }>(
      `SELECT e.id AS id, e.text AS text, e.created_at AS createdAt,
              CASE WHEN f.id IS NULL THEN 0 ELSE 1 END AS has_fragment
         FROM entries e
         LEFT JOIN fragments f ON f.id = e.id
        WHERE ${NOT_BLANK('e.text')}
          AND (f.id IS NULL OR (f.removed_at IS NULL AND f.body <> e.text))
          AND e.id NOT IN (SELECT entry_id FROM sync_tombstone_outbox)
          AND e.id NOT IN (SELECT id FROM firestore_ingest_suppressed_ids)
        ORDER BY e.created_at DESC
        LIMIT ?`,
      limit
    );

    let created = 0;
    let conflicts = 0;
    for (const row of rows) {
      const what = await projectEntry(
        { id: row.id, text: row.text, createdAt: row.createdAt },
        row.has_fragment ? 'sync' : 'desktop'
      );
      if (what === 'created') created += 1;
      if (what === 'conflict') conflicts += 1;
    }
    return { created, conflicts };
  }

  /**
   * Projects one legacy entry into the Record.
   *
   * `capture_method` is `imported` and the origin is whatever we were told — never a guess.
   * The sync payload says nothing about how a thing was captured, so the Record records that
   * it does not know.
   *
   * Returns what happened, because the three cases are genuinely different:
   *   * `created`   — new material arrived
   *   * `unchanged` — we already have it, identical
   *   * `conflict`  — we already have it and the wording differs (see `noticeRemoteWording`)
   */
  async function projectEntry(
    entry: LegacyEntryRow,
    origin: string = 'desktop'
  ): Promise<'created' | 'unchanged' | 'conflict'> {
    if (!entry.text || !entry.text.trim()) return 'unchanged';
    const suppressed = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM firestore_ingest_suppressed_ids WHERE id = ?', entry.id
    );
    if (suppressed) return 'unchanged';

    const existing = await db.getFirstAsync<{ body: string; removed_at: string | null }>(
      'SELECT body, removed_at FROM fragments WHERE id = ?',
      entry.id
    );

    if (!existing) {
      await db.runAsync(
        `INSERT INTO fragments (id, body, captured_at, capture_method, capture_origin, legacy_entry_id)
         VALUES (?, ?, ?, 'imported', ?, ?)`,
        entry.id,
        entry.text,
        entry.createdAt,
        origin,
        entry.id
      );
      return 'created';
    }

    if (existing.removed_at !== null) return 'unchanged';
    if (existing.body === entry.text) return 'unchanged';

    await noticeRemoteWording(entry.id, entry.text, existing.body);
    return 'conflict';
  }

  /**
   * The same moment, worded in two places while the devices were apart.
   *
   * What is **not** done here is the point of it. The remote text is not written into the
   * fragment, and it is not pushed onto `fragment_revisions` — a revision means "this is a
   * wording that was replaced here", and nothing of the sort happened. The legacy contract
   * carries no wording history, so which one is later is genuinely unknown, and inventing an
   * order would be the product overwriting words somebody wrote.
   *
   * The record keeps showing the local wording until the person says otherwise.
   */
  async function noticeRemoteWording(
    fragmentId: string,
    remoteText: string,
    localText: string
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO wording_conflicts (fragment_id, remote_text, local_text, noticed_at, shows)
       VALUES (?, ?, ?, ?, 'local')
       ON CONFLICT(fragment_id) DO UPDATE SET
         remote_text = excluded.remote_text,
         local_text  = excluded.local_text,
         noticed_at  = excluded.noticed_at, shows = 'local', resolved_at = NULL
       WHERE wording_conflicts.remote_text <> excluded.remote_text
          OR wording_conflicts.local_text <> excluded.local_text`,
      fragmentId,
      remoteText,
      localText,
      iso(now())
    );
  }

  /** Unresolved conflicts, for the sync surface's `one thought has two versions · both saved`. */
  async function openConflicts(): Promise<
    { fragmentId: string; remoteText: string; localText: string; shows: 'local' | 'remote'; noticedAt: number }[]
  > {
    const rows = await db.getAllAsync<{
      fragment_id: string;
      remote_text: string;
      local_text: string;
      shows: 'local' | 'remote';
      noticed_at: string;
    }>(
      'SELECT fragment_id, remote_text, local_text, shows, noticed_at FROM wording_conflicts WHERE resolved_at IS NULL ORDER BY noticed_at DESC'
    );
    return rows.map((r) => ({
      fragmentId: r.fragment_id,
      remoteText: r.remote_text,
      localText: r.local_text,
      shows: r.shows,
      noticedAt: new Date(r.noticed_at).getTime(),
    }));
  }

  /**
   * `show this one instead`. Choosing the remote wording is a correction like any other, so
   * it goes through the revision history — the local wording is kept, under the moment, as
   * `earlier wording`. Nothing is thrown away either way.
   */
  async function resolveConflict(
    fragmentId: string,
    keep: 'local' | 'remote',
    correct: (id: string, body: string) => Promise<unknown>
  ): Promise<void> {
    const row = await db.getFirstAsync<{ remote_text: string }>(
      'SELECT remote_text FROM wording_conflicts WHERE fragment_id = ? AND resolved_at IS NULL',
      fragmentId
    );
    if (!row) return;
    if (keep === 'remote') await correct(fragmentId, row.remote_text);
    await runSerializedDb(() => db.runAsync(
      'UPDATE wording_conflicts SET shows = ?, resolved_at = ? WHERE fragment_id = ? AND remote_text = ? AND resolved_at IS NULL',
      keep, iso(now()), fragmentId, row.remote_text
    ));
  }

  /**
   * Publishes removals whose undo window has passed.
   *
   * This is the other half of the eight seconds. Nothing reaches the network until the
   * window is over, so a `bring back` on either device can still find the material.
   *
   * It is also the moment a removal becomes permanent on this phone, so a voice moment's
   * content is erased here, in the same transaction (see `record/erasure.ts`).
   *
   * Each removal is **claimed** by deleting its `pending_removals` row, and only a claim
   * that deleted it goes on. `bring back` starts the same way, so whichever of the two gets
   * the row decides: a moment brought back at the last instant is neither tombstoned nor
   * erased, and two overlapping flushes publish it once.
   */
  async function publishDueRemovals(dueIds: string[]): Promise<number> {
    const published: string[] = [];
    const recordings: string[] = [];
    for (const id of dueIds) {
      const done: { claimed: boolean; audio: string | null } = { claimed: false, audio: null };
      await db.withTransactionAsync(async () => {
        const claim = await db.runAsync(
          `DELETE FROM pending_removals
            WHERE fragment_id = ? AND publish_at <= ?
              AND fragment_id IN (SELECT id FROM fragments WHERE removed_at IS NOT NULL)`,
          id,
          iso(now())
        );
        if (claim.changes === 0) return;
        await db.runAsync('DELETE FROM entries WHERE id = ?', id);
        if (options.dequeue) await options.dequeue(db, id);
        if (options.tombstone) await options.tombstone(db, id);
        done.audio = await eraseRemovedContent(db, id);
        done.claimed = true;
      });
      if (!done.claimed) continue;
      published.push(id);
      if (done.audio) recordings.push(done.audio);
    }
    // After the commit: a file deleted for a transaction that then rolled back would be a
    // recording lost from a moment that still exists.
    for (const path of recordings) {
      if (options.deleteAudio) await finishAudioErasure(db, path, options.deleteAudio);
    }
    if (published.length) options.onPublished?.(published);
    return published.length;
  }

  return {
    mirrorFragment: serializeRecordWrite(mirrorFragment),
    mirrorCatchUp: serializeRecordWrite(mirrorCatchUp),
    projectCatchUp: serializeRecordWrite(projectCatchUp),
    projectEntry: serializeRecordWrite(projectEntry),
    noticeRemoteWording: serializeRecordWrite(noticeRemoteWording),
    openConflicts,
    resolveConflict,
    publishDueRemovals: serializeRecordWrite(publishDueRemovals),
  };
}

export type RecordBridge = ReturnType<typeof createBridge>;
