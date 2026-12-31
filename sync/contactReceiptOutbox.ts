import type { RecordDb } from '../record/db';
import { getDatabase } from '../storage/db';
import { runSerializedDb } from '../storage/runSerializedDb';
import { isSyncAccessBlocked } from '../monetization/syncAccessPolicy';
import { getOrInitAuth } from './firebaseAuth';
import { getOrInitFirestore } from './firebaseSync';
import { isFirebaseSyncConfigured } from './firebaseConfig';
import { acknowledgeContactDelivery } from './contactSharing';

/** Enqueue only if SQLite actually contains the received copy, never on a network snapshot alone. */
export async function queueContactReceipt(db: RecordDb, recipient: string, sender: string, id: string) {
  await db.runAsync(`INSERT OR IGNORE INTO contact_receipt_outbox (recipient_uid, sender_uid, delivery_id)
    SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM received_entry_sources s JOIN fragments f ON f.id = s.fragment_id
      WHERE f.id = ? AND f.removed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM firestore_ingest_suppressed_ids WHERE id = ?)`, recipient, sender, id, id, id);
}

export async function drainContactReceipts(db: RecordDb, recipient: string,
  current: () => boolean, acknowledge: (sender: string, id: string) => Promise<void>,
  serialize: <T>(task: () => Promise<T>) => Promise<T> = task => task()) {
  const rows = await serialize(() => db.getAllAsync<{ sender_uid: string; delivery_id: string }>(
    'SELECT sender_uid, delivery_id FROM contact_receipt_outbox WHERE recipient_uid = ? LIMIT 100', recipient));
  for (const row of rows) {
    if (!current()) return;
    try {
      await acknowledge(row.sender_uid, row.delivery_id);
      if (!current()) return;
      await serialize(() => db.runAsync('DELETE FROM contact_receipt_outbox WHERE recipient_uid = ? AND sender_uid = ? AND delivery_id = ?',
        recipient, row.sender_uid, row.delivery_id));
    } catch { /* The durable receipt stays pending for the next sync tick, including after restart. */ }
  }
}

let flushing = false;
export async function flushContactReceipts() {
  if (flushing || !isFirebaseSyncConfigured() || isSyncAccessBlocked()) return;
  const user = getOrInitAuth().currentUser;
  if (!user || user.isAnonymous) return;
  const current = () => getOrInitAuth().currentUser?.uid === user.uid && !isSyncAccessBlocked();
  flushing = true;
  try {
    const db = await getDatabase();
    await drainContactReceipts(db, user.uid, current,
      (sender, id) => acknowledgeContactDelivery(getOrInitFirestore(), user.uid, sender, id), runSerializedDb);
  } finally { flushing = false; }
}
