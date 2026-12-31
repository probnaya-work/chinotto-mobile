import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { storeReceivedSource } from '../syncStorage';
import { drainContactReceipts, queueContactReceipt } from '../../sync/contactReceiptOutbox';

it('acknowledges only a saved local copy, retries durably and isolates recipient accounts', async () => {
  const db = openTestDb();
  try {
    await migrate(db);
    const queued = () => db.getAllAsync('SELECT * FROM contact_receipt_outbox');
    await queueContactReceipt(db, 'recipient', 'sender', 'copy');
    expect(await queued()).toEqual([]);
    await storeReceivedSource(db, 'copy', 'A thought', new Date().toISOString(), 'Alex');
    await queueContactReceipt(db, 'recipient', 'sender', 'copy');
    await queueContactReceipt(db, 'recipient', 'sender', 'copy');
    expect(await queued()).toHaveLength(1);
    const ack = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    await drainContactReceipts(db, 'recipient', () => true, ack);
    expect(await queued()).toHaveLength(1);
    await drainContactReceipts(db, 'different-account', () => true, ack);
    expect(ack).toHaveBeenCalledTimes(1);
    await drainContactReceipts(db, 'recipient', () => false, ack);
    expect(await queued()).toHaveLength(1);
    await drainContactReceipts(db, 'recipient', () => true, ack);
    expect(ack).toHaveBeenLastCalledWith('sender', 'copy');
    expect(await queued()).toEqual([]);
  } finally { db.close(); }
});

it('retains an uncertain receipt if the account changes during acknowledgement', async () => {
  const db = openTestDb();
  try {
    await migrate(db);
    await storeReceivedSource(db, 'copy', 'Thought', new Date().toISOString(), 'Alex');
    await queueContactReceipt(db, 'recipient', 'sender', 'copy');
    let active = true;
    await drainContactReceipts(db, 'recipient', () => active, async () => { active = false; });
    expect(await db.getAllAsync('SELECT * FROM contact_receipt_outbox')).toHaveLength(1);
  } finally { db.close(); }
});
