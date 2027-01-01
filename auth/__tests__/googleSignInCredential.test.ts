import { GoogleAuthProvider } from 'firebase/auth';
import { Platform } from 'react-native';
import { GoogleOneTapSignIn } from 'react-native-nitro-google-signin';
import { createFirebaseGoogleCredential, GoogleUserCanceledError } from '../googleSignInCredential';
import { googleOAuthClients } from '../googleSyncConfig';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('../googleSyncConfig', () => ({
  googleOAuthClients: jest.fn(),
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

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(googleOAuthClients).mockReturnValue({ webClientId: 'staging.apps.googleusercontent.com' });
});

afterEach(() => jest.restoreAllMocks());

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

test('configures the iOS OAuth client and converts the returned ID token to a Firebase credential', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const clients = {
    webClientId: 'staging.apps.googleusercontent.com',
    iosClientId: 'ios.apps.googleusercontent.com',
  };
  jest.mocked(googleOAuthClients).mockReturnValue(clients);
  jest.mocked(GoogleOneTapSignIn.presentExplicitSignIn).mockResolvedValue({
    type: 'success',
    data: { idToken: 'ios-id-token' },
  } as Awaited<ReturnType<typeof GoogleOneTapSignIn.presentExplicitSignIn>>);

  await createFirebaseGoogleCredential();

  expect(GoogleOneTapSignIn.configure).toHaveBeenCalledWith({
    ...clients,
    offlineAccess: false,
    autoSelectOnSignIn: false,
  });
  expect(GoogleOneTapSignIn.checkPlayServices).not.toHaveBeenCalled();
  expect(GoogleAuthProvider.credential).toHaveBeenCalledWith('ios-id-token');
});
