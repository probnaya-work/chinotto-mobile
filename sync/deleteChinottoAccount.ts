import { deleteUser, signOut, type User } from 'firebase/auth';

import { AppleUserCanceledError } from '../auth/appleSignInCredential';
import { GoogleUserCanceledError } from '../auth/googleSignInCredential';
import { reauthenticateAndRevokeAppleForDeletion } from '../auth/reauthenticateApple';
import { cleanupLocalSyncStateAfterAccountDeletion } from './accountDeletionCleanup';
import { deleteAllFirestoreDataForUid } from './deleteUserFirestoreData';
import { pauseSyncForCloudAccountDeletion } from './deviceRevocation';
import { firebaseAuthErrorCode, getOrInitAuth } from './firebaseAuth';
import { isFirebaseSyncConfigured } from './firebaseConfig';

export type DeleteChinottoAccountFailure =
  | 'not_configured'
  | 'not_signed_in'
  | 'network'
  | 'unknown';

export class DeleteChinottoAccountError extends Error {
  constructor(
    public readonly failure: DeleteChinottoAccountFailure,
    message?: string
  ) {
    super(message ?? failure);
    this.name = 'DeleteChinottoAccountError';
  }
}

function isLikelyNetworkError(err: unknown): boolean {
  const code = firebaseAuthErrorCode(err);
  if (
    code === 'auth/network-request-failed' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'failed-precondition'
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /network|offline|timed?\s*out|unavailable/i.test(msg);
}

async function finalizeDeletionAfterUserRemoved(user: User): Promise<void> {
  await cleanupLocalSyncStateAfterAccountDeletion();
  const auth = getOrInitAuth();
  if (auth.currentUser === user) {
    await signOut(auth).catch(() => {});
  }
}

/**
 * Confirms the current identity before deleting any Firestore data.
 */
export async function deleteChinottoAccountForCurrentUser(
  reauthenticate = reauthenticateAndRevokeAppleForDeletion
): Promise<void> {
  const resumeSync = pauseSyncForCloudAccountDeletion();
  try {
    await confirmAndDeleteCloudAccount(reauthenticate);
  } finally {
    resumeSync();
  }
}

async function confirmAndDeleteCloudAccount(reauthenticate: () => Promise<void>): Promise<void> {
  if (!isFirebaseSyncConfigured()) {
    throw new DeleteChinottoAccountError('not_configured', 'Firebase sync is not configured');
  }
  const auth = getOrInitAuth();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    throw new DeleteChinottoAccountError('not_signed_in');
  }
  try {
    await reauthenticate();
  } catch (e: unknown) {
    if (e instanceof AppleUserCanceledError || e instanceof GoogleUserCanceledError) throw e;
    if (isLikelyNetworkError(e)) {
      throw new DeleteChinottoAccountError('network');
    }
    throw new DeleteChinottoAccountError('unknown', e instanceof Error ? e.message : undefined);
  }

  if (auth.currentUser !== user) {
    throw new DeleteChinottoAccountError('not_signed_in', 'Your sign-in changed. Open account settings again.');
  }

  try {
    await deleteAllFirestoreDataForUid(user.uid);
  } catch (e: unknown) {
    if (isLikelyNetworkError(e)) {
      throw new DeleteChinottoAccountError('network');
    }
    throw new DeleteChinottoAccountError('unknown', e instanceof Error ? e.message : undefined);
  }

  if (auth.currentUser !== user) {
    throw new DeleteChinottoAccountError('not_signed_in', 'Your sign-in changed. Open account settings again.');
  }

  try {
    await deleteUser(user);
  } catch (e: unknown) {
    const code = firebaseAuthErrorCode(e);
    if (code === 'auth/user-not-found') {
      await finalizeDeletionAfterUserRemoved(user);
      return;
    }
    if (isLikelyNetworkError(e)) {
      throw new DeleteChinottoAccountError('network');
    }
    throw new DeleteChinottoAccountError('unknown', e instanceof Error ? e.message : undefined);
  }

  await finalizeDeletionAfterUserRemoved(user);
}
