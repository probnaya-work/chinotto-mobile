import { useEffect, useRef, useState } from 'react';
import { deleteDoc, doc, type Firestore } from 'firebase/firestore';
import { blockContact, blockedContacts, acceptInvitation, invitationMessage, inviteContact, parseInvitation, previewInvitation, removeContact,
  deliveryIdFor, sendEntry, watchContacts, watchCurrentDelivery, watchEntryDeliveries, type ContactDelivery, type Contact, type DeliveryStatus, type Invitation, type SharedEntry } from './contactSharing';

type Field = { label: string; value: string; change: (s: string) => void; maxLength?: number };
type Action = { placement?: 'invite' | 'back' | 'secondary'; contactUid?: string; label: string; deliveryStatus?: DeliveryStatus; run: () => void };
type Stage = 'opening' | 'unavailable' | 'contacts' | 'invite' | 'join' | 'preview' | 'created' | 'send' | 'sent' | 'remove' | 'block' | 'blocked';

export function useContactPicker(db: Firestore, uid: string, initialName: string, entry: SharedEntry | undefined,
  uuid: () => string, hash: (text: string) => Promise<string>, shareCode: (message: string) => Promise<string | void>, initialInvitation?: string) {
  const [people, setPeople] = useState<Contact[] | null>(null);
  const [blocked, setBlocked] = useState<Contact[]>([]);
  const [contactsFailed, setContactsFailed] = useState(false);
  const [stage, stageTo] = useState<Stage>(initialInvitation ? 'opening' : 'contacts');
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [selected, select] = useState<Contact | null>(null);
  const [message, say] = useState('');
  const [busy, setBusy] = useState(false);
  const [deliveries, setDeliveries] = useState<ContactDelivery[]>([]);
  const [currentDeliveries, setCurrentDeliveries] = useState<Record<string, ContactDelivery>>({});
  const [deliveryError, setDeliveryError] = useState(false);
  const [contentHash, setContentHash] = useState<string | null>(null);
  const lock = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    const stop = watchContacts(db, uid, contacts => {
      setPeople(contacts); setContactsFailed(false);
    }, () => setContactsFailed(true));
    return () => { active.current = false; stop(); };
  }, [db, uid]);

  useEffect(() => {
    setDeliveries([]); setDeliveryError(false); setContentHash(null);
    if (!entry) return;
    let active = true;
    void hash(entry.body).then(value => { if (active) setContentHash(value); }).catch(() => {
      if (active) setDeliveryError(true);
    });
    const stop = watchEntryDeliveries(db, uid, entry.id, values => {
      setDeliveries(values); setDeliveryError(false);
    }, () => setDeliveryError(true));
    return () => { active = false; stop(); };
  }, [db, uid, entry?.id, entry?.body, hash]);

  useEffect(() => {
    setCurrentDeliveries({});
    if (!entry || !contentHash || !people) return;
    let active = true;
    const stops: (() => void)[] = [];
    for (const person of people) void deliveryIdFor(uid, person.uid, entry, hash).then(id => {
      if (!active) return;
      stops.push(watchCurrentDelivery(db, uid, id, {
        sourceId: entry.id, recipientUid: person.uid, recipientName: person.name, contentHash,
      }, delivery => {
        if (active) setCurrentDeliveries(previous => {
          const next = { ...previous };
          if (delivery) next[id] = delivery; else delete next[id];
          return next;
        });
      }, () => { if (active) setDeliveryError(true); }));
    }).catch(() => { if (active) setDeliveryError(true); });
    return () => { active = false; stops.forEach(stop => stop()); };
  }, [db, uid, entry?.id, entry?.body, people, contentHash, hash]);

  const history = [...new Map([...deliveries, ...Object.values(currentDeliveries)].map(item => [item.id, item])).values()]
    .sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0));

  function deliveryStatus(person: Contact): DeliveryStatus | undefined {
    const previous = history.filter(item => item.recipientUid === person.uid);
    const exact = contentHash && previous.find(item => item.contentHash === contentHash);
    if (exact) return exact.receivedAt ? 'received' : exact.legacy ? 'unknown' : 'pending';
    return previous.length ? 'earlier' : undefined;
  }

  useEffect(() => {
    if (stage !== 'created' || !code) return;
    const token = parseInvitation(code).token;
    const accepted = people?.find(person => person.invitationToken === token);
    if (!accepted) return;
    select(accepted);
    stageTo(entry ? 'send' : 'contacts');
    say(accepted.name + ' is in your contacts.');
  }, [stage, code, people, entry]);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!initialInvitation) return;
    let current = true;
    stageTo('opening');
    say('');
    void previewInvitation(db, uid, initialInvitation).then(result => {
      if (!current) return;
      showInvitation(result);
    }).catch(error => {
      if (!current) return;
      stageTo('unavailable');
      say(error instanceof Error && !('code' in error) ? error.message :
        'Check your connection or ask for a new invitation.');
    });
    return () => { current = false; };
  }, [db, uid, initialInvitation, attempt]);

  function showInvitation(result: Invitation) {
    setInvite(result);
    if (result.connected) {
      stageTo('contacts');
      say(result.name + ' is already in your contacts.');
    } else {
      stageTo('preview');
      say('');
    }
  }

  function go(stage: Stage) { stageTo(stage); say(''); }
  async function perform(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    say('');
    try { await task(); }
    catch (error) {
      if (active.current) say(error instanceof Error && !('code' in error) ? error.message :
        stage === 'send' ? 'Sending wasn’t confirmed. Check your connection and try again.' :
        'Could not complete this action. Check the invitation or your connection and try again.');
    } finally { lock.current = false; if (active.current) setBusy(false); }
  }
  async function shareInvitation(url: string) {
    try {
      const feedback = await shareCode(invitationMessage(url));
      if (active.current && feedback) say(feedback);
    } catch {
      if (active.current) say('The sharing menu could not open. Tap Share invitation link to try again.');
    }
  }
  const actions: Action[] = [];
  let ready: { name: string; link: string; share: () => void; revoke: () => void } | undefined;
  const fields: Field[] = [];
  let hint = '';
  let title = 'contacts';
  if (stage === 'opening') {
    title = 'opening invitation…';
  } else if (stage === 'unavailable') {
    title = 'could not open invitation';
    actions.push({ label: 'try again', run: () => setAttempt(n => n + 1) });
  } else if (stage === 'contacts') {
    title = entry === undefined ? 'contacts' : 'Send a copy to';
    if (contactsFailed) hint = 'Contacts could not be loaded. Check your connection and reopen Contacts.';
    else if (!people) hint = 'Loading contacts…';
    else if (!people.length) hint = 'No contacts yet.';
    for (const person of people ?? []) actions.push({ contactUid: person.uid, label: person.name, deliveryStatus: entry ? deliveryStatus(person) : undefined, run: () => {
      select(person); go(entry === undefined ? 'remove' : 'send');
    } });
    actions.push({ placement: 'invite', label: 'invite someone', run: () => go('invite') });
    if (!entry) actions.push({ placement: 'secondary', label: 'use an invitation', run: () => { setCode(''); go('join'); } });
    if (!entry) actions.push({ placement: 'secondary', label: 'blocked contacts', run: () => perform(async () => {
      const rows = await blockedContacts(db, uid);
      if (active.current) { setBlocked(rows); go('blocked'); }
    }) });
  } else if (stage === 'blocked') {
    title = 'blocked contacts';
    hint = blocked.length ? 'Unblocking allows a new invitation. It won’t reconnect you.' : 'No blocked contacts.';
    for (const person of blocked) actions.push({ label: 'unblock ' + person.name, run: () => perform(async () => {
      await deleteDoc(doc(db, 'users', uid, 'contactBlocks', person.uid));
      if (active.current) setBlocked(people => people.filter(other => other.uid !== person.uid));
    }) });
  } else if (stage === 'invite' || stage === 'preview') {
    title = stage === 'invite' ? 'Invite a contact' : 'invitation from ' + invite?.name;
    hint = stage === 'invite' ? 'This is the name they’ll see on your invitation.' : 'They’ll see your name. Only copies you send will appear in their Record.';
    fields.push({ label: 'Your name', value: name, change: setName, maxLength: 80 });
    actions.push(stage === 'invite' ? { label: 'Share invitation', run: () => perform(async () => {
      const result = await inviteContact(db, uid, name, uuid());
      if (!active.current) return;
      setCode(result); go('created');
      await shareInvitation(result);
    }) } : { label: 'accept invitation', run: () => perform(async () => {
      if (!invite) return;
      await acceptInvitation(db, uid, name, invite);
      go('contacts'); say(invite.name + ' is in your contacts.');
    }) });
  } else if (stage === 'created') {
    title = 'Invitation link ready';
    ready = {
      name: name.trim(), link: invitationMessage(code),
      share: () => perform(() => shareInvitation(code)),
      revoke: () => perform(async () => {
        await deleteDoc(doc(db, 'users', uid, 'contactInvites', parseInvitation(code).token));
        if (active.current) go('contacts');
      }),
    };
  } else if (stage === 'join') {
    title = 'use an invitation';
    fields.push({ label: 'Invitation link or code', value: code, change: setCode });
    actions.push({ label: 'view invitation', run: () => perform(async () => {
      const result = await previewInvitation(db, uid, code);
      showInvitation(result);
    }) });
  } else if (stage === 'sent') {
    title = 'copy sent';
    hint = selected && deliveryStatus(selected) === 'received' ? 'Received in their Chinotto.' : 'Sent. Waiting for their Chinotto to confirm receipt.';
  } else if (selected) {
    title = selected.name;
    if (stage === 'send' && entry !== undefined) {
      title = 'send to ' + selected.name + '?';
      hint = 'They’ll get a copy with your name. Deleting yours won’t remove theirs.';
      actions.push({ label: 'send', run: () => perform(async () => {
        const id = await deliveryIdFor(uid, selected.uid, entry, hash);
        if (!active.current) return;
        const digest = await hash(entry.body);
        if (!active.current) return;
        const result = await sendEntry(db, uid, selected.uid, entry.body, id, {
          sourceId: entry.id, recipientUid: selected.uid, recipientName: selected.name, contentHash: digest,
        });
        if (!active.current) return;
        go('sent'); say((result === 'sent' ? 'Sent to ' : 'Already sent to ') + selected.name + '.');
      }) });
    } else if (stage === 'block') {
      hint = 'Blocking ends sharing and prevents new connections. Reporting also sends both account IDs to Chinotto for review. No thoughts are attached.';
      for (const report of [false, true]) actions.push({
        label: report ? 'report and block' : 'block contact',
        run: () => perform(async () => {
          await blockContact(db, uid, selected, report);
          if (active.current) { go('contacts'); say(report ? 'Reported and blocked.' : 'Contact blocked.'); }
        }),
      });
    } else {
      actions.push({ placement: 'secondary', label: 'block or report', run: () => go('block') });
      hint = 'Sharing stops for both of you. Copies already sent stay in each Record.';
      actions.push({ label: 'remove contact', run: () => perform(async () => {
        await removeContact(db, uid, selected.uid); go('contacts');
      }) });
    }
  }
  if (stage !== 'contacts' && stage !== 'opening' && stage !== 'sent') actions.push({ placement: 'back', label: 'back to contacts', run: () => go('contacts') });
  return { stage, title, hint, ready, canInvite: people !== null || contactsFailed, recipient: stage === 'send' || stage === 'sent' ? selected?.name : undefined,
    entryPreview: ['contacts', 'send', 'sent'].includes(stage) ? entry?.body : undefined,
    deliveries: history, deliveryError, fields, actions, busy, message };
}
