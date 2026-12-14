const mockDeleteAll = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockCleanup = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockReauth = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockDeleteUser = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockSignOut = jest.fn((..._args: unknown[]) => Promise.resolve());

jest.mock('../firebaseConfig', () => ({
  isFirebaseSyncConfigured: jest.fn(() => true),
}));

const mockAuth: { currentUser: { uid: string; isAnonymous: boolean } | null } = {
  currentUser: { uid: 'test-uid', isAnonymous: false },
};

jest.mock('../firebaseAuth', () => ({
  getOrInitAuth: jest.fn(() => mockAuth),
  firebaseAuthErrorCode: (e: unknown) =>
    e && typeof e === 'object' && 'code' in e ? String((e as { code: string }).code) : '',
}));

jest.mock('../deleteUserFirestoreData', () => ({
  deleteAllFirestoreDataForUid: (uid: string) => mockDeleteAll(uid),
}));

jest.mock('../accountDeletionCleanup', () => ({
  cleanupLocalSyncStateAfterAccountDeletion: () => mockCleanup(),
}));

jest.mock('../../auth/reauthenticateApple', () => ({
  reauthenticateAndRevokeAppleForDeletion: () => mockReauth(),
}));

jest.mock('firebase/auth', () => ({
  deleteUser: (u: unknown) => mockDeleteUser(u),
  signOut: (a: unknown) => mockSignOut(a),
}));

import {
  DeleteChinottoAccountError,
  deleteChinottoAccountForCurrentUser,
} from '../deleteChinottoAccount';
import { AppleUserCanceledError } from '../../auth/appleSignInCredential';

describe('deleteChinottoAccountForCurrentUser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth.currentUser = { uid: 'test-uid', isAnonymous: false };
    mockDeleteUser.mockImplementation(async () => {
      mockAuth.currentUser = null;
    });
  });

  it('throws not_signed_in when user is anonymous', async () => {
    mockAuth.currentUser = { uid: 'anon', isAnonymous: true };
    const err = await deleteChinottoAccountForCurrentUser().then(
      () => {
        throw new Error('expected rejection');
      },
      (e: unknown) => e
    );
    expect(err).toBeInstanceOf(DeleteChinottoAccountError);
    expect(err).toMatchObject({ failure: 'not_signed_in' });
    expect(mockReauth).not.toHaveBeenCalled();
    expect(mockDeleteAll).not.toHaveBeenCalled();
  });

  it('reauthenticates before removing Firestore data and deleting the user', async () => {
    await deleteChinottoAccountForCurrentUser();

    expect(mockReauth.mock.invocationCallOrder[0]).toBeLessThan(mockDeleteAll.mock.invocationCallOrder[0]);
    expect(mockDeleteAll).toHaveBeenCalledWith('test-uid');
    expect(mockDeleteUser).toHaveBeenCalled();
    expect(mockCleanup).toHaveBeenCalled();
  });

  it('leaves cloud data alone when the user cancels the credential prompt', async () => {
    mockReauth.mockRejectedValueOnce(new AppleUserCanceledError());

    await expect(deleteChinottoAccountForCurrentUser()).rejects.toBeInstanceOf(AppleUserCanceledError);
    expect(mockDeleteAll).not.toHaveBeenCalled();
    expect(mockDeleteUser).not.toHaveBeenCalled();
    expect(mockCleanup).not.toHaveBeenCalled();
  });

  it('uses the supplied provider and stops if the sign-in changes', async () => {
    const reauthenticate = async () => {
      mockAuth.currentUser = { uid: 'other-uid', isAnonymous: false };
    };

    await expect(deleteChinottoAccountForCurrentUser(reauthenticate)).rejects.toMatchObject({
      failure: 'not_signed_in',
    });
    expect(mockDeleteAll).not.toHaveBeenCalled();
    expect(mockReauth).not.toHaveBeenCalled();
  });

  it('treats auth/user-not-found as success path with cleanup', async () => {
    mockDeleteUser.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'auth/user-not-found' }));

    await deleteChinottoAccountForCurrentUser();

    expect(mockSignOut).toHaveBeenCalled();
    expect(mockCleanup).toHaveBeenCalled();
  });
});
