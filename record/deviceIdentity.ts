import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// Only a random installation ID. Never put a Firebase UID, credential or thought here.
// A device-only item cannot migrate to a second iPhone via an encrypted backup.
const key = 'chinotto.sync.device.v1';
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
export const deviceIdentity = Platform.OS === 'ios' ? {
  read: () => SecureStore.getItemAsync(key, options),
  save: (id: string) => SecureStore.setItemAsync(key, id, options),
} : undefined;
