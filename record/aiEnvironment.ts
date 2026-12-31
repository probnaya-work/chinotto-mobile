import { NativeModules, Platform } from 'react-native';

export type BillingEnvironment = 'sandbox' | 'production';

// A release binary can run in Apple Sandbox or on the public store. Keep
// status, customer linking, checkout, restore and questions on one route.
export function makeEnvironmentResolver(read: () => Promise<unknown>) {
  let pending: Promise<BillingEnvironment> | undefined;
  return (): Promise<BillingEnvironment> => {
    if (!pending) {
      pending = Promise.resolve().then(read).then((value): BillingEnvironment => {
        if (value !== 'production' && value !== 'sandbox') throw new Error();
        return value;
      }).catch(() => {
        pending = undefined;
        throw new Error('Could not check the App Store. Please try again.');
      });
    }
    return pending;
  };
}

export const aiEnvironment = makeEnvironmentResolver(() => {
  if (process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT === '1') return 'sandbox';
  if (Platform.OS === 'ios') return NativeModules.ChinottoStoreEnvironment.current();
  return 'production';
});
