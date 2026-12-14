import { reauthenticateWithCredential } from 'firebase/auth';
import { requestFirebaseAppleSignIn } from '../appleSignInCredential';
import { reauthenticateAndRevokeAppleForDeletion } from '../reauthenticateApple';

const mockUser = { getIdToken: jest.fn(async () => 'firebase-id-token') };
const mockAuth = {
  currentUser: mockUser as typeof mockUser | null,
  config: { apiKey: 'firebase-key' },
  app: { options: { appId: 'firebase-ios-app-id' } },
};

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { ios: { bundleIdentifier: 'com.chinotto.mobile' } } } }));
jest.mock('../../sync/firebaseAuth', () => ({ getOrInitAuth: () => mockAuth }));
jest.mock('firebase/auth', () => ({ reauthenticateWithCredential: jest.fn() }));
jest.mock('../appleSignInCredential', () => ({ requestFirebaseAppleSignIn: jest.fn() }));

const credential = {} as Awaited<ReturnType<typeof requestFirebaseAppleSignIn>>['credential'];
const originalFetch = global.fetch;
const fetchMock = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.currentUser = mockUser;
  global.fetch = fetchMock;
  fetchMock.mockResolvedValue({ ok: true });
  jest.mocked(requestFirebaseAppleSignIn).mockResolvedValue({ credential, authorizationCode: 'apple-code' });
});

afterEach(() => {
  global.fetch = originalFetch;
});

it('reauthenticates the Firebase user before revoking the Apple grant', async () => {
  await reauthenticateAndRevokeAppleForDeletion();

  expect(reauthenticateWithCredential).toHaveBeenCalledWith(mockUser, credential);
  expect(jest.mocked(reauthenticateWithCredential).mock.invocationCallOrder[0])
    .toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
  expect(fetchMock).toHaveBeenCalledWith(
    'https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=firebase-key',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ios-Bundle-Identifier': 'com.chinotto.mobile',
        'X-Firebase-GMPID': 'firebase-ios-app-id',
      },
      body: JSON.stringify({ providerId: 'apple.com', tokenType: '3', token: 'apple-code', idToken: 'firebase-id-token' }),
    }
  );
});

it('does not send a revocation request when the Apple authorization code is missing', async () => {
  jest.mocked(requestFirebaseAppleSignIn).mockResolvedValueOnce({ credential, authorizationCode: null });
  await expect(reauthenticateAndRevokeAppleForDeletion()).rejects.toThrow('authorization code');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('stops account deletion when the provider rejects revocation', async () => {
  fetchMock.mockResolvedValueOnce({ ok: false });
  await expect(reauthenticateAndRevokeAppleForDeletion()).rejects.toThrow('could not be revoked');
});
