import { GoogleAuthProvider } from 'firebase/auth';
import { Platform } from 'react-native';
import { googleOAuthClients } from './googleSyncConfig';

export class GoogleUserCanceledError extends Error {}

export async function createFirebaseGoogleCredential() {
  const clients = googleOAuthClients();
  if (!clients) throw new Error('Google sign-in is unavailable in this build.');

  // Load the native module when someone opens the Google flow.
  const { GoogleOneTapSignIn, isCancelledResponse, isSuccessResponse } =
    require('react-native-nitro-google-signin') as typeof import('react-native-nitro-google-signin');
  GoogleOneTapSignIn.configure({ ...clients, offlineAccess: false, autoSelectOnSignIn: false });
  if (Platform.OS === 'android') await GoogleOneTapSignIn.checkPlayServices();
  const response = await GoogleOneTapSignIn.presentExplicitSignIn();
  if (isCancelledResponse(response)) throw new GoogleUserCanceledError();
  if (!isSuccessResponse(response) || !response.data.idToken) {
    throw new Error('Google did not return a sign-in credential. Try again.');
  }
  return GoogleAuthProvider.credential(response.data.idToken);
}
