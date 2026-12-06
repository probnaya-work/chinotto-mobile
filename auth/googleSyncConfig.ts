import { Platform } from 'react-native';
import { isFirebaseSyncConfigured } from '../sync/firebaseConfig';

export function googleOAuthClients() {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (
    process.env.EXPO_PUBLIC_ENABLE_GOOGLE_SYNC !== '1' ||
    !isFirebaseSyncConfigured() ||
    !webClientId ||
    (Platform.OS !== 'android' && (Platform.OS !== 'ios' || !iosClientId))
  ) {
    return null;
  }
  return { webClientId, ...(Platform.OS === 'ios' ? { iosClientId } : {}) };
}
