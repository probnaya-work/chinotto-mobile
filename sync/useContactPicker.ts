import { useEffect, useRef, useState } from 'react';
import { deleteDoc, doc, type Firestore } from 'firebase/firestore';
import { acceptInvitation, invitationMessage, inviteContact, parseInvitation, previewInvitation, removeContact,
  deliveryIdFor, sendEntry, watchContacts, type Contact, type Invitation, type SharedEntry } from './contactSharing';

type Field = { label: string; value: string; change: (s: string) => void; maxLength?: number };
type Action = { placement?: 'invite' | 'back' | 'secondary'; contactUid?: string; label: string; run: () => void };
type Stage = 'opening' | 'unavailable' | 'contacts' | 'invite' | 'join' | 'preview' | 'created' | 'send' | 'sent' | 'remove';

export function useContactPicker(db: Firestore, uid: string, initialName: string, entry: SharedEntry | undefined,
  uuid: () => string, hash: (text: string) => Promise<string>, shareCode: (message: string) => Promise<string | void>, initialInvitation?: string) {
  const [people, setPeople] = useState<Contact[] | null>(null);
  const [contactsFailed, setContactsFailed] = useState(false);
  const [stage, stageTo] = useState<Stage>(initialInvitation ? 'opening' : 'contacts');
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [selected, select] = useState<Contact | null>(null);
  const [message, say] = useState('');
  const [busy, setBusy] = useState(false);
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
  const actions: Action[] = [];
  const fields: Field[] = [];
  let hint = '';
  let title = 'contacts';
  if (stage === 'opening') {
    title = 'opening invitation…';
  } else if (stage === 'unavailable') {
    title = 'could not open invitation';
    actions.push({ label: 'try again', run: () => setAttempt(n => n + 1) });
  } else if (stage === 'contacts') {
    title = entry === undefined ? 'contacts' : 'share a thought';
    if (entry && people?.length) hint = 'Send a copy to';
    if (contactsFailed) hint = 'Contacts could not be loaded. Check your connection and reopen Contacts.';
    else if (!people) hint = 'Loading contacts…';
    else if (!people.length) hint = 'No contacts yet.';
    for (const person of people ?? []) actions.push({ contactUid: person.uid, label: person.name, run: () => {
      select(person); go(entry === undefined ? 'remove' : 'send');
    } });
    actions.push({ placement: 'invite', label: 'invite someone', run: () => go('invite') });
    if (!entry) actions.push({ placement: 'secondary', label: 'use an invitation', run: () => { setCode(''); go('join'); } });
  } else if (stage === 'invite' || stage === 'preview') {
    title = stage === 'invite' ? 'Invite a contact' : 'invitation from ' + invite?.name;
    hint = stage === 'invite' ? 'This is the name they’ll see on your invitation.' : 'You choose which thoughts to send to each other.';
    fields.push({ label: 'Your name', value: name, change: setName, maxLength: 80 });
    actions.push(stage === 'invite' ? { label: 'Create invitation link', run: () => perform(async () => {
      const result = await inviteContact(db, uid, name, uuid());
      if (active.current) { setCode(result); go('created'); }
    }) } : { label: 'accept invitation', run: () => perform(async () => {
      if (!invite) return;
      await acceptInvitation(db, uid, name, invite);
      go('contacts'); say(invite.name + ' is in your contacts.');
    }) });
  } else if (stage === 'created') {
    title = 'your invitation';
    hint = 'Send this link privately. One person can accept within seven days.';
    actions.push({ label: 'Send link…', run: () => perform(async () => {
      const feedback = await shareCode(invitationMessage(code));
      if (feedback) say(feedback);
    }) },
      { placement: 'secondary', label: 'Cancel link', run: () => perform(async () => {
        await deleteDoc(doc(db, 'users', uid, 'contactInvites', parseInvitation(code).token)); go('contacts');
      }) });
  } else if (stage === 'join') {
    title = 'use an invitation';
    fields.push({ label: 'Invitation link or code', value: code, change: setCode });
    actions.push({ label: 'view invitation', run: () => perform(async () => {
      const result = await previewInvitation(db, uid, code);
      showInvitation(result);
    }) });
  } else if (stage === 'sent') {
    title = 'copy sent';
    hint = 'Your original stays in your Record.';
  } else if (selected) {
    title = selected.name;
    if (stage === 'send' && entry !== undefined) {
      title = 'send to ' + selected.name + '?';
      hint = 'This entry will appear in their Chinotto. Each of you can edit your own copy.';
      actions.push({ label: 'send', run: () => perform(async () => {
        const id = await deliveryIdFor(uid, selected.uid, entry, hash);
        if (!active.current) return;
        const result = await sendEntry(db, uid, selected.uid, entry.body, id);
        if (!active.current) return;
        go('sent'); say((result === 'sent' ? 'Sent to ' : 'Already sent to ') + selected.name + '.');
      }) });
    } else {
      hint = 'Removing this contact stops future sharing. Entries you already received stay with you.';
      actions.push({ label: 'remove contact', run: () => perform(async () => {
        await removeContact(db, uid, selected.uid); go('contacts');
      }) });
    }
  }
  if (stage !== 'contacts' && stage !== 'opening' && stage !== 'sent') actions.push({ placement: 'back', label: 'back to contacts', run: () => go('contacts') });
  return { stage, title, hint, canInvite: people !== null || contactsFailed, recipient: stage === 'send' || stage === 'sent' ? selected?.name : undefined,
    entryPreview: ['contacts', 'send', 'sent'].includes(stage) ? entry?.body : undefined, fields, actions, busy, message };
}
