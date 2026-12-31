import { act, renderHook } from '@testing-library/react-native';
import type { Firestore } from 'firebase/firestore';
import { createHash } from 'node:crypto';
import { useContactPicker } from '../../sync/useContactPicker';
import { blockContact, entryToShare, inviteContact, sendEntry, watchContacts } from '../../sync/contactSharing';

jest.mock('../../sync/contactSharing', () => ({
  ...jest.requireActual('../../sync/contactSharing'),
  watchContacts: jest.fn(), blockContact: jest.fn(), sendEntry: jest.fn(), inviteContact: jest.fn(),
}));

const db = {} as Firestore;
const hash = async (value: string) => createHash('sha256').update(value).digest('hex');
const entry = entryToShare('source', 'Книги\n1. Первая\n2. Вторая', null, 'https://example.test/books');

it('requires choosing a person and sending explicitly, and reuses the delivery ID after reopening', async () => {
  jest.mocked(watchContacts).mockImplementation((_db, _uid, receive) => {
    receive([{ uid: 'partner', name: 'Sam' }]);
    return () => {};
  });
  jest.mocked(sendEntry).mockResolvedValue('sent');
  const mount = () => renderHook(() => useContactPicker(db, 'author', 'Alex', entry, () => 'unused', hash, jest.fn()));
  for (let attempt = 0; attempt < 2; attempt++) {
    const view = mount();
    act(() => view.result.current.actions.find(a => a.label === 'Sam')!.run());
    expect(sendEntry).toHaveBeenCalledTimes(attempt);
    await act(async () => { await view.result.current.actions.find(a => a.label === 'send')!.run(); });
    expect(view.result.current.message).toBe('Sent to Sam.');
    expect(view.result.current).toMatchObject({ stage: 'sent', recipient: 'Sam', entryPreview: entry.body });
    view.unmount();
  }
  const [first, retry] = jest.mocked(sendEntry).mock.calls;
  expect(first).toEqual(retry);
  expect(first.slice(1, 4)).toEqual(['author', 'partner', 'Книги\n1. Первая\n2. Вторая\n\nhttps://example.test/books']);
});

it('keeps recipient selection, invitations and incoming links in their own contexts', () => {
  jest.mocked(watchContacts).mockImplementation((_db, _uid, receive) => {
    receive([]);
    return () => {};
  });
  const mount = (sharing: boolean) => renderHook(() => useContactPicker(
    db, 'author', 'Alex', sharing ? entry : undefined, () => 'unused', hash, jest.fn(),
  ));
  const share = mount(true);
  expect(share.result.current.actions.map(action => action.placement)).toEqual(['invite']);
  act(() => share.result.current.actions[0].run());
  expect(share.result.current.stage).toBe('invite');
  act(() => share.result.current.actions.find(action => action.placement === 'back')!.run());
  expect(share.result.current.entryPreview).toBe(entry.body);
  share.unmount();

  const settings = mount(false);
  act(() => settings.result.current.actions.find(action => action.placement === 'secondary')!.run());
  expect(settings.result.current.stage).toBe('join');
  settings.unmount();
});

it('opens sharing immediately and reuses the same invitation when the sheet is dismissed', async () => {
  const url = 'https://getchinotto.app/invite#author:550e8400-e29b-41d4-a716-446655440000';
  jest.mocked(inviteContact).mockResolvedValue(url);
  const share = jest.fn().mockResolvedValue(undefined);
  const view = renderHook(() => useContactPicker(db, 'author', 'Alex', entry, () => 'token', hash, share));
  const press = async (label: string) => {
    await act(async () => { await view.result.current.actions.find(a => a.label === label)!.run(); });
  };
  await press('invite someone');
  await press('Share invitation');
  expect(view.result.current).toMatchObject({ stage: 'created', title: 'Invitation link ready', message: '' });
  expect(share).toHaveBeenCalledWith(url);
  expect(view.result.current.ready).toMatchObject({ name: 'Alex', link: url });
  await act(async () => { await view.result.current.ready!.share(); });
  expect(inviteContact).toHaveBeenCalledTimes(1);
  expect(share).toHaveBeenCalledTimes(2);
  view.unmount();
});

it('requires a separate decision to include a report when blocking', async () => {
  const person = {uid:'partner', name:'Sam'};
  jest.mocked(watchContacts).mockImplementation((_db, _uid, receive) => { receive([person]); return () => {}; });
  const view = renderHook(() => useContactPicker(db, 'author', 'Alex', undefined, () => 'unused', hash, jest.fn()));
  const press = async (label: string) => {
    await act(async () => { await view.result.current.actions.find(a => a.label === label)!.run(); });
  };
  await press('Sam');
  await press('block or report');
  expect(blockContact).not.toHaveBeenCalled();
  await press('block contact');
  expect(blockContact).toHaveBeenCalledWith(db,'author',person,false);
  view.unmount();
});
