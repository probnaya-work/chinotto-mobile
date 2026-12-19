import { act, renderHook } from '@testing-library/react-native';
import type { Firestore } from 'firebase/firestore';
import { createHash } from 'node:crypto';
import { useContactPicker } from '../../sync/useContactPicker';
import { entryToShare, sendEntry, watchContacts } from '../../sync/contactSharing';

jest.mock('../../sync/contactSharing', () => ({
  ...jest.requireActual('../../sync/contactSharing'),
  watchContacts: jest.fn(), sendEntry: jest.fn(),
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
