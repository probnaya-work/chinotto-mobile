import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { createPrivacy } from '../privacy';
import { ChinottoApp } from '../ChinottoApp';
import { testAppServices } from '../__testsupport__/appServices';
import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { acceptInvitation, contactInvitationFromUrl, invitationMessage, parseInvitation, previewInvitation } from '../../sync/contactSharing';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../widgets/widgetThoughtsBridge', () => ({ refreshWidgetThoughtsFromLocalDb: jest.fn(async () => {}) }));
jest.mock('../../sync/firebaseConfig', () => ({ isFirebaseSyncConfigured: () => true }));
jest.mock('../../sync/firebaseAuth', () => ({
  getOrInitAuth: () => ({ currentUser: { uid: 'recipient', displayName: 'Sam' } }),
}));
jest.mock('../../sync/firebaseSync', () => {
  const db = {};
  return { getOrInitFirestore: () => db };
});
jest.mock('../../sync/contactSharing', () => ({
  ...jest.requireActual('../../sync/contactSharing'),
  previewInvitation: jest.fn(), acceptInvitation: jest.fn(), watchContacts: () => () => {},
}));

const token = 'b57df15b-34e0-44bf-b748-8522d8d27fa1';
const legacy = 'chinotto-contact:author:' + token;
const link = 'https://getchinotto.app/invite#author:' + token;

afterEach(() => { jest.clearAllMocks(); jest.restoreAllMocks(); });

it('shares a clickable link and still reads previously issued invitations', () => {
  const expected = { from: 'author', token };
  expect(invitationMessage(legacy)).toBe(link);
  expect(parseInvitation('Open Chinotto → Settings → Contacts → Use an invitation.\n\n' + legacy)).toEqual(expected);
  expect(parseInvitation(link)).toEqual(expected);
  expect(contactInvitationFromUrl('chinotto://invite#author:' + token)).toEqual(expected);
  for (const bad of [link.replace('getchinotto.app', 'example.test'), link.replace('/invite', '/sync'), link + '#extra', 'chinotto://invite']) {
    expect(contactInvitationFromUrl(bad)).toBeNull();
  }
});

it('retains a cold-start invitation through account setup, previews the sender and waits for Accept', async () => {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(link);
  const db = openTestDb();
  await migrate(db);
  const services = testAppServices(db, null, jest.fn());
  let uid: string | null = null;
  services.syncPorts.configured = () => true;
  services.syncPorts.currentUserId = () => uid;
  services.syncAccount.hasSyncAccess = () => true;
  jest.mocked(previewInvitation).mockResolvedValue({ from: 'author', token, name: 'Alex' });
  const app = render(<ChinottoApp services={services} />);
  try {
    fireEvent.press(await screen.findByText('continue to sync'));
    expect(previewInvitation).not.toHaveBeenCalled();
    // Complete the same authentication callback the sign-in sheet uses.
    services.syncAccount.signInWithApple = async () => { uid = 'recipient'; return 'signed-in'; };
    const signIn = await screen.findByRole('button', { name: /continue with apple/i });
    await act(async () => { fireEvent.press(signIn); });
    expect(await screen.findByText('invitation from Alex')).toBeTruthy();
    expect(acceptInvitation).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText('accept invitation'));
    await waitFor(() => expect(acceptInvitation).toHaveBeenCalledWith(expect.anything(), 'recipient', 'Sam',
      { from: 'author', token, name: 'Alex' }));
  } finally { app.unmount(); db.close(); }
});

it('opens a warm invitation, reports an unavailable link, and lets the recipient dismiss it', async () => {
  let open!: (e: { url: string }) => void;
  jest.spyOn(Linking, 'addEventListener').mockImplementation((_event, callback) => {
    open = callback;
    return { remove() {} };
  });
  const db = openTestDb(); await migrate(db);
  const services = testAppServices(db, null, jest.fn());
  services.syncPorts.configured = () => true;
  services.syncPorts.currentUserId = () => 'recipient';
  jest.mocked(previewInvitation).mockRejectedValue(new Error('This invitation is unavailable.'));
  const app = render(<ChinottoApp services={services} />);
  try {
    await act(async () => open({ url: 'chinotto://invite#author:' + token }));
    expect(await screen.findByText('This invitation is unavailable.')).toBeTruthy();
    expect(screen.queryByText('accept invitation')).toBeNull();
    fireEvent.press(screen.getByText('‹ back'));
    expect(screen.queryByText('could not open invitation')).toBeNull();
  } finally { app.unmount(); db.close(); }
});

it('waits for device unlock before resolving an incoming invitation', async () => {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(link);
  const db = openTestDb(); await migrate(db);
  const services = testAppServices(db, null, jest.fn());
  services.syncPorts.configured = () => true;
  services.syncPorts.currentUserId = () => 'recipient';
  let locked = true;
  const state = () => ({ enabled: true, locked, epoch: 1 });
  const privacy = createPrivacy({
    state: async () => state(), authenticate: async () => ({ success: true }),
    complete: async () => { locked = false; return state(); }, rendered: async () => {},
  });
  jest.mocked(previewInvitation).mockResolvedValue({ from: 'author', token, name: 'Alex' });
  const app = render(<ChinottoApp services={{ ...services, privacy }} />);
  try {
    await waitFor(() => expect(privacy.snapshot().ready).toBe(true));
    expect(previewInvitation).not.toHaveBeenCalled();
    await act(async () => { await privacy.request('unlock'); });
    expect(await screen.findByText('invitation from Alex')).toBeTruthy();
    expect(acceptInvitation).not.toHaveBeenCalled();
  } finally { app.unmount(); db.close(); }
});
