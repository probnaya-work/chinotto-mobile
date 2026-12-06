import { GoogleAuthProvider } from 'firebase/auth';
import { GoogleOneTapSignIn } from 'react-native-nitro-google-signin';
import { createFirebaseGoogleCredential, GoogleUserCanceledError } from '../googleSignInCredential';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('../googleSyncConfig', () => ({
  googleOAuthClients: () => ({ webClientId: 'staging.apps.googleusercontent.com' }),
}));
jest.mock('firebase/auth', () => ({
  GoogleAuthProvider: { credential: jest.fn() },
}));
jest.mock('react-native-nitro-google-signin', () => ({
  GoogleOneTapSignIn: {
    configure: jest.fn(),
    checkPlayServices: jest.fn(),
    presentExplicitSignIn: jest.fn(),
  },
  isCancelledResponse: (response: { type: string }) => response.type === 'cancelled',
  isSuccessResponse: (response: { type: string }) => response.type === 'success',
}));

beforeEach(() => jest.clearAllMocks());

test('exchanges the selected account’s ID token for a Firebase credential', async () => {
  jest.mocked(GoogleOneTapSignIn.presentExplicitSignIn).mockResolvedValue({
    type: 'success',
    data: { idToken: 'staging-id-token' },
  } as Awaited<ReturnType<typeof GoogleOneTapSignIn.presentExplicitSignIn>>);

  await createFirebaseGoogleCredential();

  expect(GoogleOneTapSignIn.configure).toHaveBeenCalledWith({
    webClientId: 'staging.apps.googleusercontent.com',
    offlineAccess: false,
    autoSelectOnSignIn: false,
  });
  expect(GoogleOneTapSignIn.checkPlayServices).toHaveBeenCalledTimes(1);
  expect(GoogleAuthProvider.credential).toHaveBeenCalledWith('staging-id-token');
});

test('returns a cancellation when the account picker is dismissed', async () => {
  jest.mocked(GoogleOneTapSignIn.presentExplicitSignIn).mockResolvedValue({
    type: 'cancelled',
    data: null,
  });
  await expect(createFirebaseGoogleCredential()).rejects.toBeInstanceOf(GoogleUserCanceledError);
  expect(GoogleAuthProvider.credential).not.toHaveBeenCalled();
});
