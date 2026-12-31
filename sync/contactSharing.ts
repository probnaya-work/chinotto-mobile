import {
  collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, limit, onSnapshot,
  query, runTransaction, serverTimestamp, setDoc, writeBatch, type Firestore,
  where,
} from 'firebase/firestore';

export type SharedEntry = { id: string; body: string };
export type DeliveryStatus = 'received' | 'pending' | 'unknown' | 'earlier';
export type ContactDelivery = {
  id: string; sourceId: string; recipientUid: string; recipientName: string;
  contentHash: string; sentAt: number | null; receivedAt: number | null;
  legacy?: boolean;
};
export type DeliveryDetails = Pick<ContactDelivery, 'sourceId' | 'recipientUid' | 'recipientName' | 'contentHash'>;

export function watchEntryDeliveries(db: Firestore, uid: string, sourceId: string,
  receive: (items: ContactDelivery[]) => void, failed: () => void) {
  return onSnapshot(query(collection(db, 'users', uid, 'contactDeliveries'), where('sourceId', '==', sourceId)), snap => {
    receive(snap.docs.flatMap(row => {
      const value = row.data();
      if (typeof value.recipientUid !== 'string' || typeof value.recipientName !== 'string' || typeof value.contentHash !== 'string') return [];
      return [{ id: row.id, sourceId, recipientUid: value.recipientUid, recipientName: value.recipientName,
        contentHash: value.contentHash, sentAt: value.sentAt?.toMillis?.() ?? null, receivedAt: value.receivedAt?.toMillis?.() ?? null }];
    }).sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0)));
  }, failed);
}

/** Old receipts contain only sentAt. The deterministic ID can recover the current version. */
export function watchCurrentDelivery(db: Firestore, uid: string, id: string, details: DeliveryDetails,
  receive: (delivery: ContactDelivery | null) => void, failed: () => void) {
  return onSnapshot(doc(db, 'users', uid, 'contactDeliveries', id), row => {
    receive(row.exists() ? { id, ...details, sentAt: row.get('sentAt')?.toMillis?.() ?? null,
      receivedAt: row.get('receivedAt')?.toMillis?.() ?? null, legacy: !row.get('sourceId') } : null);
  }, failed);
}

/** Called only after the recipient has durably saved the independent local copy. */
export async function acknowledgeContactDelivery(db: Firestore, recipient: string, sender: string, id: string) {
  const receipt = doc(db, 'users', sender, 'contactDeliveries', id);
  await runTransaction(db, async tx => {
    const row = await tx.get(receipt);
    if (!row.exists() || row.get('recipientUid') !== recipient || row.get('receivedAt')) return;
    tx.update(receipt, { receivedAt: serverTimestamp() });
  });
}

export function entryToShare(id: string, text: string, quote?: string | null, url?: string | null): SharedEntry {
  const parts = [text];
  if (quote && !text.includes(quote)) parts.push(quote);
  if (url && !parts.some(part => part.includes(url))) parts.push(url);
  return { id, body: parts.filter(part => part.trim()).join('\n\n') };
}

// The same snapshot has one recipient-owned ID across retries, restarts and devices.
export async function deliveryIdFor(uid: string, other: string, entry: SharedEntry, hash: (text: string) => Promise<string>) {
  const hex = await hash(JSON.stringify([uid, other, entry.id, entry.body]));
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

export type Contact = { uid: string; name: string; invitationToken?: string };
export type Invitation = { from: string; token: string; name: string; connected?: boolean };

const oldInviteInstructions = 'Open Chinotto → Settings → Contacts → Use an invitation.\n\n';
const invitePage = 'https://getchinotto.app/invite';
const inviteScheme = 'chinotto://invite';
const invitationParts = /^([A-Za-z0-9_-]{1,128}):([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/;

export function contactInvitationFromUrl(url: string) {
  const [base, fragment, extra] = url.trim().split('#');
  if ((base !== invitePage && base !== inviteScheme) || !fragment || extra !== undefined) return null;
  const match = invitationParts.exec(fragment);
  return match ? { from: match[1], token: match[2] } : null;
}

export function parseInvitation(value: string) {
  const linked = contactInvitationFromUrl(value);
  if (linked) return linked;
  const clean = value.trim();
  const code = clean.startsWith(oldInviteInstructions) ? clean.slice(oldInviteInstructions.length) : clean;
  const match = code.startsWith('chinotto-contact:') && invitationParts.exec(code.slice('chinotto-contact:'.length));
  if (!match) throw new Error('Paste the complete Chinotto invitation.');
  return { from: match[1], token: match[2] };
}

export function invitationMessage(value: string) {
  const { from, token } = parseInvitation(value);
  return invitePage + '#' + from + ':' + token;
}

function contactName(value: string) {
  const name = value.trim();
  if (!name || name.length > 80) throw new Error('Enter the name your contact will see (up to 80 characters).');
  return name;
}

export function watchContacts(db: Firestore, uid: string, receive: (people: Contact[]) => void, failed: () => void) {
  return onSnapshot(collection(db, 'users', uid, 'contacts'), snap => {
    receive(snap.docs.map(row => ({ uid: row.id, name: String(row.get('name')), invitationToken: row.get('invite') }))
      .sort((a, b) => a.name.localeCompare(b.name)));
  }, failed);
}

export async function inviteContact(db: Firestore, uid: string, name: string, token: string) {
  await setDoc(doc(db, 'users', uid, 'contactInvites', token), {
    name: contactName(name), createdAt: serverTimestamp(),
  });
  return invitePage + '#' + uid + ':' + token;
}

export async function previewInvitation(db: Firestore, uid: string, value: string): Promise<Invitation> {
  const invite = parseInvitation(value);
  if (invite.from === uid) throw new Error('This is your own invitation.');
  const previous = await getDocFromServer(doc(db, 'users', uid, 'contacts', invite.from));
  if (previous.exists() && previous.get('invite') === invite.token) {
    return { ...invite, name: String(previous.get('name')), connected: true };
  }
  const row = await getDocFromServer(doc(db, 'users', invite.from, 'contactInvites', invite.token)).catch(error => {
    if (error?.code === 'permission-denied') throw new Error('This invitation is unavailable. Ask for a new link.');
    throw error;
  });
  if (!row.exists()) throw new Error('This invitation is unavailable.');
  return { ...invite, name: String(row.get('name')) };
}

export async function acceptInvitation(db: Firestore, uid: string, name: string, invite: Invitation) {
  const ownName = contactName(name);
  if (invite.from === uid) throw new Error('This is your own invitation.');
  const source = doc(db, 'users', invite.from, 'contactInvites', invite.token);
  const own = doc(db, 'users', uid, 'contacts', invite.from);
  await runTransaction(db, async tx => {
    const existing = await tx.get(own);
    if (existing.exists() && existing.get('invite') === invite.token) return;
    const pending = await tx.get(source);
    if (!pending.exists()) throw new Error('This invitation is unavailable.');
    if (existing.exists()) {
      tx.delete(source);
      return;
    }
    tx.set(own, { name: pending.get('name'), invite: invite.token });
    tx.set(doc(db, 'users', invite.from, 'contacts', uid), { name: ownName, invite: invite.token });
    tx.delete(source);
  });
}

export async function removeContact(db: Firestore, uid: string, other: string) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', uid, 'contacts', other));
  batch.delete(doc(db, 'users', other, 'contacts', uid));
  await batch.commit();
}

export async function blockedContacts(db: Firestore, uid: string): Promise<Contact[]> {
  const snapshot = await getDocsFromServer(collection(db, 'users', uid, 'contactBlocks'));
  return snapshot.docs.map(row => ({ uid: row.id, name: String(row.get('name')) }));
}

export async function blockContact(db: Firestore, uid: string, person: Contact, report: boolean) {
  // The block, mutual disconnect and optional report succeed together.
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', uid, 'contacts', person.uid));
  batch.delete(doc(db, 'users', person.uid, 'contacts', uid));
  batch.set(doc(db, 'users', uid, 'contactBlocks', person.uid), { name: person.name });
  if (report) batch.set(doc(collection(db, 'users', uid, 'reports')), {
    kind: 'contact', other: person.uid, createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function sendEntry(db: Firestore, uid: string, other: string, text: string, deliveryId: string, details?: DeliveryDetails) {
  if (!text.trim()) throw new Error('Choose a thought with text.');
  const receipt = doc(db, 'users', uid, 'contactDeliveries', deliveryId);
  try {
    return await runTransaction(db, async tx => {
      if ((await tx.get(receipt)).exists()) return 'already sent';
      // Snapshot the name established with this recipient, including when our profile name changes.
      const membership = await tx.get(doc(db, 'users', other, 'contacts', uid));
      if (!membership.exists()) throw new Error('This person is no longer in your contacts.');
      const sharedFrom = contactName(String(membership.get('name') ?? ''));
      tx.set(doc(db, 'users', other, 'entries', deliveryId), {
        text, sharedFrom, ...(details ? { sharedBy: uid } : {}), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      tx.set(receipt, { ...(details ?? {}), sentAt: serverTimestamp() });
      return 'sent';
    });
  } catch (error) {
    // A concurrent retry can be evaluated as an update after the other delivery commits.
    // Only the sender's atomic receipt can confirm that outcome.
    const committed = await getDocFromServer(receipt).catch(() => null);
    if (!committed?.exists()) throw error;
    return 'already sent';
  }
}

export async function deleteContactData(db: Firestore, uid: string) {
  // Close the outstanding invitations and remove both ends of each relationship first.
  for (const kind of ['contactInvites', 'contacts', 'contactDeliveries', 'contactBlocks']) {
    const rows = query(collection(db, 'users', uid, kind), limit(100));
    for (;;) {
      const page = await getDocsFromServer(rows);
      if (page.empty) break;
      for (const item of page.docs) {
        if (kind === 'contacts') await removeContact(db, uid, item.id);
        else await deleteDoc(item.ref);
      }
    }
  }
}
