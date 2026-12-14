import Constants from 'expo-constants';
import { reauthenticateWithCredential } from 'firebase/auth';

import { getOrInitAuth } from '../sync/firebaseAuth';
import { requestFirebaseAppleSignIn } from './appleSignInCredential';

/**
 * Confirms the same Firebase user and revokes their native Apple grant before deletion.
 */
export async function reauthenticateAndRevokeAppleForDeletion(): Promise<void> {
  const auth = getOrInitAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No signed-in user');
  }
  const bundleId = Constants.expoConfig?.ios?.bundleIdentifier;
  const firebaseAppId = auth.app.options.appId;
  if (!bundleId || !firebaseAppId) throw new Error('Apple sign-in is not configured in this build.');
  const { credential, authorizationCode } = await requestFirebaseAppleSignIn();
  if (!authorizationCode) throw new Error('Apple did not return an authorization code');
  await reauthenticateWithCredential(user, credential);
  const idToken = await user.getIdToken();
  if (auth.currentUser !== user) throw new Error('Your sign-in changed. Open account settings again.');

  // Match Firebase's iOS revokeToken(withAuthorizationCode:) request while keeping
  // the existing Firebase JS session. The Apple code never leaves this operation.
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=${encodeURIComponent(auth.config.apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ios-Bundle-Identifier': bundleId,
        'X-Firebase-GMPID': firebaseAppId,
      },
      body: JSON.stringify({ providerId: 'apple.com', tokenType: '3', token: authorizationCode, idToken }),
    }
  );
  if (!response.ok) throw new Error('Apple sign-in could not be revoked. Please try again.');
}
