import { onIdTokenChanged, type Auth, type User } from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';

import { HEARTBEAT_MS } from '../../record/devices';
import { getOrInitAuth } from '../firebaseAuth';
import { startCloudDeviceHeartbeat, watchCloudDeviceAccess } from '../firestoreDevices';
import { cloudDeviceAccess } from '../deviceRevocation';

jest.mock('firebase/auth', () => ({ onIdTokenChanged: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  doc: jest.fn(), onSnapshot: jest.fn(), setDoc: jest.fn(), serverTimestamp: jest.fn(),
}));
jest.mock('../firebaseAuth', () => ({ getOrInitAuth: jest.fn() }));
jest.mock('../firebaseConfig', () => ({ isFirebaseSyncConfigured: () => true }));
jest.mock('../firebaseSync', () => ({ getOrInitFirestore: () => ({}) }));

const device = { id: 'current-install', name: 'iPhone', platform: 'iphone' };

function mockSession() {
  const auth = { currentUser: null } as { currentUser: User | null };
  jest.mocked(getOrInitAuth).mockReturnValue(auth as Auth);
  let observed: (user: User | null) => void = () => {};
  jest.mocked(onIdTokenChanged).mockImplementation((_auth, listener) => {
    observed = listener as typeof observed;
    return jest.fn();
  });
  return (user: { uid: string; isAnonymous: boolean } | null) => {
    auth.currentUser = user as User | null;
    observed(auth.currentUser);
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

it('verifies the live device for each account and preserves a revocation offline', () => {
  const publishAuth = mockSession();
  type Snapshot = { metadata: { fromCache: boolean }; data: () => { revokedAt?: number } | undefined };
  let observed = (_value: Snapshot) => {};
  const detach = jest.fn();
  jest.mocked(onSnapshot).mockImplementation((...args: unknown[]) => {
    observed = args[2] as typeof observed;
    return detach;
  });
  const stop = watchCloudDeviceAccess(device.id, jest.fn());
  publishAuth({ uid: 'user', isAnonymous: false });
  observed({ metadata: { fromCache: true }, data: () => undefined });
  expect(cloudDeviceAccess('user')).toBe('checking');
  observed({ metadata: { fromCache: false }, data: () => undefined });
  expect(cloudDeviceAccess('user')).toBe('active');
  observed({ metadata: { fromCache: false }, data: () => ({ revokedAt: 1 }) });
  observed({ metadata: { fromCache: true }, data: () => undefined });
  expect(cloudDeviceAccess('user')).toBe('revoked');
  const stale = observed;
  publishAuth({ uid: 'next', isAnonymous: false });
  stale({ metadata: { fromCache: false }, data: () => undefined });
  expect(cloudDeviceAccess('next')).toBe('checking');
  expect(cloudDeviceAccess('user')).toBe('checking');
  stop();
  expect(detach).toHaveBeenCalledTimes(2);
});

it('registers as soon as the Apple account is linked and refreshes only after the check-in lands', async () => {
  const publishAuth = mockSession();
  const reference = {} as ReturnType<typeof doc>;
  jest.mocked(doc).mockReturnValue(reference);
  let acknowledge: () => void = () => {};
  jest.mocked(setDoc).mockImplementationOnce(() => new Promise((resolve) => { acknowledge = resolve; }));
  jest.mocked(setDoc).mockResolvedValue(undefined);
  const refresh = jest.fn();
  const stop = startCloudDeviceHeartbeat(device, refresh);
  publishAuth({ uid: 'user', isAnonymous: true });
  expect(setDoc).not.toHaveBeenCalled();

  publishAuth({ uid: 'user', isAnonymous: false });
  expect(doc).toHaveBeenCalledWith(expect.anything(), 'users', 'user', 'devices', device.id);
  expect(setDoc).toHaveBeenCalledWith(reference, expect.objectContaining({ name: 'iPhone' }), { merge: true });
  await jest.advanceTimersByTimeAsync(HEARTBEAT_MS);
  expect(setDoc).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();

  acknowledge();
  await jest.advanceTimersByTimeAsync(HEARTBEAT_MS);
  expect(setDoc).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

it('ignores a delayed check-in from an account that signed out', async () => {
  const publishAuth = mockSession();
  let acknowledge: () => void = () => {};
  jest.mocked(setDoc).mockImplementationOnce(() => new Promise((resolve) => { acknowledge = resolve; }));
  const refresh = jest.fn();
  const stop = startCloudDeviceHeartbeat(device, refresh);
  publishAuth({ uid: 'user', isAnonymous: false });
  publishAuth(null);
  acknowledge();
  await jest.advanceTimersByTimeAsync(HEARTBEAT_MS);
  expect(refresh).not.toHaveBeenCalled();
  expect(setDoc).toHaveBeenCalledTimes(1);
  stop();
});

it('waits for Android to confirm the Record owner before registering the device', async () => {
  const publishAuth = mockSession();
  jest.mocked(setDoc).mockResolvedValue(undefined);
  const refresh = jest.fn();
  const canAnnounce = jest.fn(() => false);
  const stop = startCloudDeviceHeartbeat({ ...device, platform: 'android' }, refresh, canAnnounce);
  publishAuth({ uid: 'user', isAnonymous: false });
  expect(setDoc).not.toHaveBeenCalled();

  canAnnounce.mockReturnValue(true);
  await jest.advanceTimersByTimeAsync(HEARTBEAT_MS);
  expect(setDoc).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});
