import { act, renderHook } from '@testing-library/react-native';
import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase/firestore';
import { useContactPicker } from '../../sync/useContactPicker';
import { watchContacts, watchEntryDeliveries, watchCurrentDelivery, type ContactDelivery } from '../../sync/contactSharing';

jest.mock('../../sync/contactSharing', () => ({
  ...jest.requireActual('../../sync/contactSharing'),
  watchContacts: jest.fn(), watchEntryDeliveries: jest.fn(), watchCurrentDelivery: jest.fn(),
}));
const db = {} as Firestore;
const hash = async (value: string) => createHash('sha256').update(value).digest('hex');

it('shows persisted sharing history, distinguishes receipt from sending and identifies an older version', async () => {
  const body = '[Article](https://example.test/a)';
  let history: (items: ContactDelivery[]) => void;
  jest.mocked(watchContacts).mockImplementation((_db, _uid, receive) => { receive([{ uid: 'lesha', name: 'Lesha' }]); return jest.fn(); });
  jest.mocked(watchEntryDeliveries).mockImplementation((_db, _uid, _id, receive) => { history = receive; return jest.fn(); });
  jest.mocked(watchCurrentDelivery).mockImplementation(() => jest.fn());
  const view = renderHook<ReturnType<typeof useContactPicker>, { body: string }>(({ body }) => useContactPicker(db, 'alex', 'Alex', { id: 'original', body }, () => '', hash, jest.fn()), { initialProps: { body } });
  await act(async () => {});
  const sent: ContactDelivery = { id: 'receipt', sourceId: 'original', recipientUid: 'lesha', recipientName: 'Lesha',
    contentHash: await hash(body), sentAt: 123, receivedAt: null };
  act(() => history!([sent]));
  expect(view.result.current.actions.find(action => action.contactUid)?.deliveryStatus).toBe('pending');
  act(() => history!([{ ...sent, receivedAt: 456 }]));
  expect(view.result.current.actions.find(action => action.contactUid)?.deliveryStatus).toBe('received');
  await act(async () => { view.rerender({ body: body + '\nAn extra thought.' }); });
  act(() => history!([{ ...sent, receivedAt: 456 }]));
  expect(view.result.current.actions.find(action => action.contactUid)?.deliveryStatus).toBe('earlier');
  view.unmount();
});

it('recovers a legacy current-version send without fabricating a receipt', async () => {
  jest.mocked(watchEntryDeliveries).mockImplementation((_db, _uid, _id, receive) => { receive([]); return jest.fn(); });
  jest.mocked(watchCurrentDelivery).mockImplementation((_db, _uid, id, details, receive) => {
    receive({ id, ...details, sentAt: 100, receivedAt: null, legacy: true }); return jest.fn();
  });
  const view = renderHook(() => useContactPicker(db, 'alex', 'Alex', { id: 'original', body: 'A thought' }, () => '', hash, jest.fn()));
  await act(async () => {});
  expect(view.result.current.actions.find(action => action.contactUid)?.deliveryStatus).toBe('unknown');
  expect(view.result.current.deliveries).toHaveLength(1);
  view.unmount();
});
