import { beforeAuthStateChanged, linkWithCredential, reauthenticateWithCredential, signInWithCredential } from 'firebase/auth';
import type { Auth, AuthCredential, User, UserCredential } from 'firebase/auth';
import { linkSyncProvider, reauthenticateSyncUser, signInForSync } from '../mobileSyncIdentity';

jest.mock('firebase/auth', () => ({
  beforeAuthStateChanged: jest.fn(),
  linkWithCredential: jest.fn(),
  reauthenticateWithCredential: jest.fn(),
  signInWithCredential: jest.fn(),
}));

const credential = {} as AuthCredential;
const chooseGoogle = async () => credential;

function user(uid: string, providerId?: string): User {
  return {
    uid,
    isAnonymous: !providerId,
    providerData: providerId ? [{ providerId }] : [],
  } as User;
}

function auth(currentUser: User | null) {
  return { currentUser, authStateReady: jest.fn().mockResolvedValue(undefined) } as unknown as Auth;
}

beforeEach(() => jest.resetAllMocks());

test('signs into Firebase with Google when there is no session', async () => {
  const session = auth(null);
  const googleUser = user('google-uid', 'google.com');
  jest.mocked(signInWithCredential).mockResolvedValue({ user: googleUser } as UserCredential);
  await expect(signInForSync(session, 'google.com', chooseGoogle)).resolves.toBe(googleUser);
  expect(signInWithCredential).toHaveBeenCalledWith(session, credential);
  expect(linkWithCredential).not.toHaveBeenCalled();
});

test('rejects a Google UID other than the one already bound to this Record before publishing the session', async () => {
  const session = auth(null);
  let check = (_next: User | null) => {};
  const stop = jest.fn();
  jest.mocked(beforeAuthStateChanged).mockImplementation((_auth, callback) => {
    check = callback;
    return stop;
  });
  jest.mocked(signInWithCredential).mockImplementation(async () => {
    check(user('other-uid', 'google.com'));
    throw new Error('test expected the auth-state callback to reject');
  });
  await expect(signInForSync(session, 'google.com', chooseGoogle, 'existing-uid')).rejects.toThrow('another cloud profile');
  expect(session.currentUser).toBeNull();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('upgrades an anonymous session by linking its existing UID', async () => {
  const anonymous = user('original-uid');
  const session = auth(anonymous);
  jest.mocked(linkWithCredential).mockResolvedValue({ user: anonymous } as UserCredential);
  await expect(signInForSync(session, 'google.com', chooseGoogle)).resolves.toBe(anonymous);
  expect(linkWithCredential).toHaveBeenCalledWith(anonymous, credential);
  expect(signInWithCredential).not.toHaveBeenCalled();
});

test('keeps the existing Apple UID and handles repeated Google linking', async () => {
  const apple = user('original-uid', 'apple.com');
  const session = auth(apple);
  jest.mocked(linkWithCredential).mockResolvedValue({ user: apple } as UserCredential);
  await linkSyncProvider(session, 'google.com', chooseGoogle);
  expect(linkWithCredential).toHaveBeenCalledWith(apple, credential);
  expect(session.currentUser).toBe(apple);
  const alreadyLinked = auth(user('original-uid', 'google.com'));
  const chooseAgain = jest.fn(chooseGoogle);
  await linkSyncProvider(alreadyLinked, 'google.com', chooseAgain);
  expect(chooseAgain).not.toHaveBeenCalled();
});

test('preserves the Apple session when the Google credential belongs to another UID', async () => {
  const apple = user('original-uid', 'apple.com');
  const session = auth(apple);
  jest.mocked(linkWithCredential).mockRejectedValue({ code: 'auth/credential-already-in-use' });
  await expect(linkSyncProvider(session, 'google.com', chooseGoogle)).rejects.toThrow('another cloud profile');
  expect(session.currentUser).toBe(apple);
  expect(signInWithCredential).not.toHaveBeenCalled();
});

test('discards the credential when the Firebase session changes during the picker', async () => {
  const session = auth(user('original-uid', 'apple.com'));
  const choose = async () => {
    Object.assign(session, { currentUser: user('another-uid', 'apple.com') });
    return credential;
  };
  await expect(linkSyncProvider(session, 'google.com', choose)).rejects.toThrow('Your sign-in changed');
  expect(linkWithCredential).not.toHaveBeenCalled();
});

test('reauthenticates the same UID before a Google account operation', async () => {
  const googleUser = user('google-uid', 'google.com');
  await reauthenticateSyncUser(auth(googleUser), chooseGoogle);
  expect(reauthenticateWithCredential).toHaveBeenCalledWith(googleUser, credential);
});
