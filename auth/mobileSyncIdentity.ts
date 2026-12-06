import {
  linkWithCredential,
  reauthenticateWithCredential,
  signInWithCredential,
  type Auth,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import { firebaseAuthErrorCode } from '../sync/firebaseAuth';

export type SyncProvider = 'apple.com' | 'google.com';
type GetCredential = () => Promise<AuthCredential>;

export function assertSyncUser(auth: Auth, user: User | null) {
  if (auth.currentUser !== user) {
    throw new Error('Your sign-in changed. Open sync again to continue.');
  }
}

function providerConflict(error: unknown): never {
  switch (firebaseAuthErrorCode(error)) {
    case 'auth/credential-already-in-use':
    case 'auth/account-exists-with-different-credential':
    case 'auth/email-already-in-use':
      throw new Error('This sign-in already belongs to another cloud profile. Use the sign-in for your existing Record.');
    default:
      throw error;
  }
}

export async function signInForSync(auth: Auth, provider: SyncProvider, getCredential: GetCredential) {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (user && !user.isAnonymous) {
    if (user.providerData.some((entry) => entry.providerId === provider)) return user;
    throw new Error('Your Record already has a sign-in. Link another sign-in in Settings.');
  }
  const credential = await getCredential();
  assertSyncUser(auth, user);
  try {
    return (user ? await linkWithCredential(user, credential) : await signInWithCredential(auth, credential)).user;
  } catch (error) {
    return providerConflict(error);
  }
}

export async function linkSyncProvider(auth: Auth, provider: SyncProvider, getCredential: GetCredential) {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error('Turn on sync before linking another sign-in.');
  if (user.providerData.some((entry) => entry.providerId === provider)) return;
  const credential = await getCredential();
  assertSyncUser(auth, user);
  try {
    await linkWithCredential(user, credential);
  } catch (error) {
    if (
      firebaseAuthErrorCode(error) === 'auth/provider-already-linked' &&
      user.providerData.some((entry) => entry.providerId === provider)
    ) return;
    providerConflict(error);
  }
  assertSyncUser(auth, user);
}

export async function reauthenticateSyncUser(auth: Auth, getCredential: GetCredential) {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error('Sign in before managing this cloud account.');
  const credential = await getCredential();
  assertSyncUser(auth, user);
  await reauthenticateWithCredential(user, credential);
  assertSyncUser(auth, user);
}
