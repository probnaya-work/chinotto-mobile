import {
  beforeAuthStateChanged,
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
const PROFILE_MISMATCH = 'This phone’s Record is linked to another cloud profile. Use its existing sign-in.';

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

export async function signInForSync(
  auth: Auth,
  provider: SyncProvider,
  getCredential: GetCredential,
  expectedUid?: string | null
) {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (expectedUid && user && expectedUid !== user.uid) throw new Error(PROFILE_MISMATCH);
  if (user && !user.isAnonymous) {
    if (user.providerData.some((entry) => entry.providerId === provider)) return user;
    throw new Error('Your Record already has a sign-in. Link another sign-in in Settings.');
  }
  const credential = await getCredential();
  assertSyncUser(auth, user);
  let blocked = false;
  const unsubscribe = expectedUid && !user ? beforeAuthStateChanged(auth, (next) => {
    if (next && next.uid !== expectedUid) {
      blocked = true;
      throw new Error(PROFILE_MISMATCH);
    }
  }) : undefined;
  try {
    return (user ? await linkWithCredential(user, credential) : await signInWithCredential(auth, credential)).user;
  } catch (error) {
    if (blocked) throw new Error(PROFILE_MISMATCH);
    return providerConflict(error);
  } finally {
    unsubscribe?.();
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
