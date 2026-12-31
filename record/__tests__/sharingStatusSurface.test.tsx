import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Contacts } from '../ui/Contacts';
import { SharingStatus } from '../ui/SharingStatus';
import { useContactPicker } from '../../sync/useContactPicker';
import { watchEntryDeliveries, type ContactDelivery } from '../../sync/contactSharing';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../sync/useContactPicker', () => ({ useContactPicker: jest.fn() }));
jest.mock('../../sync/firebaseSync', () => {
  const db = {};
  return { getOrInitFirestore: () => db };
});
jest.mock('../../sync/firebaseAuth', () => ({ getOrInitAuth: () => ({}) }));
jest.mock('firebase/auth', () => ({ onAuthStateChanged: () => () => {} }));
jest.mock('../../sync/contactSharing', () => ({
  ...jest.requireActual('../../sync/contactSharing'), watchEntryDeliveries: jest.fn(),
}));
const sentAt = new Date('2026-12-24T10:00:00Z').getTime();
const delivered: ContactDelivery = { id: 'one', sourceId: 'thought', recipientUid: 'alexey', recipientName: 'Alexey', contentHash: 'hash', sentAt, receivedAt: sentAt + 1000 };
const pending: ContactDelivery = { ...delivered, id: 'two', recipientUid: 'maria', recipientName: 'Maria', receivedAt: null };
const picker = () => ({
  stage: 'contacts' as const, title: 'Send a copy to', hint: '', canInvite: true, ready: undefined,
  recipient: undefined, entryPreview: 'A thought', deliveries: [delivered, pending], deliveryError: false,
  fields: [], actions: [
    { contactUid: 'alexey', label: 'Alexey', deliveryStatus: 'received' as const, run: jest.fn() },
    { contactUid: 'maria', label: 'Maria', deliveryStatus: 'pending' as const, run: jest.fn() },
    { contactUid: 'daria', label: 'Daria', run: jest.fn() },
  ], busy: false, message: '',
});

it('keeps recipient rows compact while speaking delivery meaning, with history hidden until requested', () => {
  const state = picker();
  jest.mocked(useContactPicker).mockReturnValue(state);
  const view = render(<Contacts uid="sender" name="Sender" entry={{ id: 'thought', body: 'A thought' }} onClose={jest.fn()} />);
  expect(view.getByRole('button', { name: 'Alexey, Copy received in their Chinotto' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Maria, Sent, awaiting receipt confirmation' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Daria' })).toBeTruthy();
  expect(view.queryByText(/receipt pending|received|sharing history/i)).toBeNull();
  expect(view.queryByLabelText(/^Alexey, Copy received.*2026/)).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Sharing history' }));
  expect(view.getByLabelText(/^Alexey, Copy received.*2026/)).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Sharing history' }));
  expect(view.queryByLabelText(/^Alexey, Copy received.*2026/)).toBeNull();
  fireEvent.press(view.getByRole('button', { name: 'Daria' }));
  expect(state.actions[2].run).toHaveBeenCalledTimes(1);
});

it('opens sharing from the compact note summary and does not bubble into thought selection', () => {
  jest.mocked(watchEntryDeliveries).mockImplementation((_db, _uid, _id, receive) => { receive([delivered, pending]); return jest.fn(); });
  const onOpen = jest.fn(), stopPropagation = jest.fn();
  const view = render(<SharingStatus uid="sender" thoughtId="thought" onOpen={onOpen} />);
  expect(view.getByText('Alexey')).toBeTruthy();
  expect(view.getByText('Maria')).toBeTruthy();
  expect(view.queryByText(/shared with|received|pending/i)).toBeNull();
  fireEvent.press(view.getByRole('button', { name: /Shared with .*awaiting receipt confirmation.*Copy received/ }), { stopPropagation });
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(stopPropagation).toHaveBeenCalledTimes(1);
});

it('keeps the most recent send pending even when an older version was received', () => {
  const latest = { ...delivered, id: 'newer', contentHash: 'updated', sentAt: sentAt + 2000, receivedAt: null };
  jest.mocked(watchEntryDeliveries).mockImplementation((_db, _uid, _id, receive) => { receive([latest, delivered]); return jest.fn(); });
  const view = render(<SharingStatus uid="sender" thoughtId="thought" onOpen={jest.fn()} />);
  expect(view.getAllByText('Alexey')).toHaveLength(1);
  expect(view.getByRole('button', { name: 'Shared with Alexey, Sent, awaiting receipt confirmation' })).toBeTruthy();
});

it('marks a legacy receipt as unknown rather than waiting for an acknowledgement it cannot provide', () => {
  jest.mocked(watchEntryDeliveries).mockImplementation((_db, _uid, _id, receive) => { receive([{ ...pending, legacy: true }]); return jest.fn(); });
  const view = render(<SharingStatus uid="sender" thoughtId="thought" onOpen={jest.fn()} />);
  expect(view.getByRole('button', { name: 'Shared with Maria, Sent, receipt unavailable' })).toBeTruthy();
});

it('filters a hundred contacts by name and opens the last result by its contact id', () => {
  const people = Array.from({ length: 100 }, (_, i) => ({
    label: 'Person ' + (i + 1), contactUid: String(i + 1), run: jest.fn(),
  }));
  jest.mocked(useContactPicker).mockReturnValue({ ...picker(), entryPreview: undefined, actions: people });
  const view = render(<Contacts uid="sender" name="Sender" onClose={jest.fn()} />);
  expect(view.queryByText('Person 100')).toBeNull();
  const search = view.getByLabelText('Search contacts');
  fireEvent.changeText(search, ' PERSON 100 ');
  fireEvent.press(view.getByRole('button', { name: 'Person 100' }));
  expect(people[99].run).toHaveBeenCalledTimes(1);
  fireEvent.changeText(search, 'missing');
  expect(view.getByText('No matching contacts')).toBeTruthy();
  fireEvent.changeText(search, '');
  expect(view.getByRole('button', { name: 'Person 1' })).toBeTruthy();
});

it('puts prior recipients first as receipts arrive and preserves alphabetical order during search', () => {
  const people = ['Ada Lee', 'Bea Lee', 'Cara Lee', 'Dan Wu', 'Eve Lee'].map(label => ({
    label, contactUid: label, run: jest.fn(),
  }));
  const state = { ...picker(), actions: people };
  jest.mocked(useContactPicker).mockReturnValue(state);
  const props = { uid: 'sender', name: 'Sender', entry: { id: 'thought', body: 'A thought' }, onClose: jest.fn() };
  const view = render(<Contacts {...props} />);
  const names = () => view.getAllByRole('button').map(button => button.props.accessibilityLabel?.split(',')[0])
    .filter(name => people.some(person => person.label === name));
  expect(names()).toEqual(people.map(person => person.label));
  const statuses = [undefined, 'pending', undefined, 'earlier', 'received'] as const;
  jest.mocked(useContactPicker).mockReturnValue({
    ...state, actions: people.map((person, i) => ({ ...person, deliveryStatus: statuses[i] })),
  });
  view.rerender(<Contacts {...props} />);
  expect(names()).toEqual(['Bea Lee', 'Dan Wu', 'Eve Lee', 'Ada Lee', 'Cara Lee']);
  fireEvent.changeText(view.getByLabelText('Search contacts'), 'lee');
  expect(names()).toEqual(['Bea Lee', 'Eve Lee', 'Ada Lee', 'Cara Lee']);
});
