import { Platform } from 'react-native';
import { googleOAuthClients } from '../auth/googleSyncConfig';
import { isAndroidSyncAccount } from '../sync/androidSyncAccount';
import { cloudDeviceAccess, isCloudAccountDeletionInFlight, isThisDeviceRevoked } from '../sync/deviceRevocation';
import { getOrInitAuth } from '../sync/firebaseAuth';
import { isPaywallEnabled } from './paywallConfig';
import { getCachedHasSyncEntitlement, isSubscriptionHydrated } from './subscriptionState';

// The access mirror describes free sync availability, independent of AI purchases.
export function hasSyncAccess(): boolean {
  return true;
}

/** Still require an authorized account and device before moving any data. */
export function isSyncAccessBlocked(): boolean {
  if (isCloudAccountDeletionInFlight()) return true;
  if (googleOAuthClients()) {
    const user = getOrInitAuth().currentUser;
    if (!user || user.isAnonymous || cloudDeviceAccess(user.uid) !== 'active') return true;
    if (Platform.OS === 'android') return !isAndroidSyncAccount(user.uid);
  }
  if (isThisDeviceRevoked()) {
    return true;
  }
  if (Platform.OS === 'android') return true;
  return false;
}

/**
 * **`__DEV__` / diagnostics:** why {@link hasSyncAccess} may be false (mirror writes `active: false`).
 */
export function getSyncAccessPolicyDebug(): {
  paywallEnabled: boolean;
  subscriptionHydrated: boolean;
  hasEntitlement: boolean;
  hasSyncAccess: boolean;
  thisDeviceRevoked: boolean;
} {
  return {
    thisDeviceRevoked: isThisDeviceRevoked(),
    paywallEnabled: isPaywallEnabled(),
    subscriptionHydrated: isSubscriptionHydrated(),
    hasEntitlement: getCachedHasSyncEntitlement(),
    hasSyncAccess: hasSyncAccess(),
  };
}
