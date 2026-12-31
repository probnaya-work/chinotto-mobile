import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CustomerInfo } from 'react-native-purchases';
import { googleOAuthClients } from '../../auth/googleSyncConfig';
import { getOrInitAuth } from '../../sync/firebaseAuth';
import { pauseSyncForCloudAccountDeletion, setThisDeviceRevoked, storeCloudDeviceAccess } from '../../sync/deviceRevocation';
import { syncEntitlementCacheFromCustomerInfo } from '../../src/services/purchases/entitlementCache';
import { CHINOTTO_PRO_ENTITLEMENT_ID } from '../../src/services/purchases/constants';
import { hasSyncAccess, isSyncAccessBlocked } from '../syncAccessPolicy';
import { isSubscriptionHydrated, loadSubscriptionState, persistSubscribed, resetSubscriptionStateForTests } from '../subscriptionState';

jest.mock('../paywallConfig', () => ({ isPaywallEnabled: () => true }));
jest.mock('../../auth/googleSyncConfig', () => ({ googleOAuthClients: jest.fn() }));
jest.mock('../../sync/firebaseAuth', () => ({ getOrInitAuth: jest.fn() }));

const oauth = jest.mocked(googleOAuthClients);
const auth = jest.mocked(getOrInitAuth);

function signIn(uid: string, isAnonymous = false) {
  auth.mockReturnValue({ currentUser: { uid, isAnonymous } } as ReturnType<typeof getOrInitAuth>);
}

function expectFreeSync() {
  expect(hasSyncAccess()).toBe(true);
  expect(isSyncAccessBlocked()).toBe(false);
}

describe('free sync after the 3.2 transition', () => {
  beforeEach(async () => {
    resetSubscriptionStateForTests();
    await AsyncStorage.clear();
    setThisDeviceRevoked(false);
    oauth.mockReturnValue({} as NonNullable<ReturnType<typeof googleOAuthClients>>);
    signIn('record-a');
    storeCloudDeviceAccess('record-a', 'active');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    storeCloudDeviceAccess(null, 'checking');
    setThisDeviceRevoked(false);
    resetSubscriptionStateForTests();
  });

  it('allows an active device before subscription hydration and after storage failure', async () => {
    expect(isSubscriptionHydrated()).toBe(false);
    expectFreeSync();
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage unavailable'));
    await loadSubscriptionState();
    expect(isSubscriptionHydrated()).toBe(true);
    expectFreeSync();
  });

  it('keeps sync enabled across purchase, restore, expiry and cancellation cache changes', async () => {
    await persistSubscribed(true);
    expectFreeSync();
    await persistSubscribed(false);
    const active = { entitlements: { active: { [CHINOTTO_PRO_ENTITLEMENT_ID]: {} } } } as unknown as CustomerInfo;
    syncEntitlementCacheFromCustomerInfo(active);
    expectFreeSync();
    syncEntitlementCacheFromCustomerInfo({ entitlements: { active: {} } } as unknown as CustomerInfo);
    expectFreeSync();
    syncEntitlementCacheFromCustomerInfo(null);
    expectFreeSync();
    syncEntitlementCacheFromCustomerInfo(active);
    expectFreeSync();
  });

  it('still requires the active device to belong to the authenticated account', () => {
    signIn('record-a', true);
    expect(isSyncAccessBlocked()).toBe(true);
    signIn('record-b');
    expect(isSyncAccessBlocked()).toBe(true);
    storeCloudDeviceAccess('record-b', 'active');
    expectFreeSync();
    storeCloudDeviceAccess('record-b', 'revoked');
    expect(isSyncAccessBlocked()).toBe(true);
    setThisDeviceRevoked(true);
    storeCloudDeviceAccess('record-b', 'active');
    expect(isSyncAccessBlocked()).toBe(true);
    setThisDeviceRevoked(false);
    const resume = pauseSyncForCloudAccountDeletion();
    try {
      expect(isSyncAccessBlocked()).toBe(true);
    } finally {
      resume();
    }
    expectFreeSync();
  });
});
