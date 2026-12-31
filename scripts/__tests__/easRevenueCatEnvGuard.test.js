const {
  assertEasPaywallHasStoreKey,
  parseEnableSyncPaywall,
} = require('../easRevenueCatEnvGuard.cjs');

describe('parseEnableSyncPaywall', () => {
  it('treats true/1/yes as on', () => {
    expect(parseEnableSyncPaywall('true')).toBe(true);
    expect(parseEnableSyncPaywall('1')).toBe(true);
    expect(parseEnableSyncPaywall('yes')).toBe(true);
  });
});

describe('assertEasPaywallHasStoreKey', () => {
  it('no-op when not an EAS build', () => {
    expect(() =>
      assertEasPaywallHasStoreKey({
        EXPO_PUBLIC_ENABLE_PAYWALL: 'true',
        EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: '',
      }),
    ).not.toThrow();
  });

  it('no-op when EAS but paywall off', () => {
    expect(() =>
      assertEasPaywallHasStoreKey({
        EAS_BUILD: 'true',
        EXPO_PUBLIC_ENABLE_PAYWALL: 'false',
        EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: '',
      }),
    ).not.toThrow();
  });

  it('throws when EAS + paywall on + missing key', () => {
    expect(() =>
      assertEasPaywallHasStoreKey({
        EAS_BUILD: 'true',
        EXPO_PUBLIC_ENABLE_PAYWALL: 'true',
        EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: '',
      }),
    ).toThrow(/EXPO_PUBLIC_REVENUECAT_IOS_API_KEY/);
  });

  it('throws when EAS + paywall on + test_* key', () => {
    expect(() =>
      assertEasPaywallHasStoreKey({
        EAS_BUILD: '1',
        EXPO_PUBLIC_ENABLE_PAYWALL: 'true',
        EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: 'test_foo',
      }),
    ).toThrow(/test_\*/);
  });

  it('passes when EAS + paywall on + appl_* key', () => {
    expect(() =>
      assertEasPaywallHasStoreKey({
        EAS_BUILD: 'true',
        EXPO_PUBLIC_ENABLE_PAYWALL: 'true',
        EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: 'appl_xxxxxxxx',
      }),
    ).not.toThrow();
  });
});

it('validates Play checkout independently from the App Store key', () => {
  const env = { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EXPO_PUBLIC_ENABLE_PAYWALL: '1' };
  expect(() => assertEasPaywallHasStoreKey(env)).not.toThrow();
  const pro = { ...env, EXPO_PUBLIC_ENABLE_ANDROID_PRO: '1' };
  expect(() => assertEasPaywallHasStoreKey(pro)).toThrow(/ANDROID_API_KEY/);
  expect(() => assertEasPaywallHasStoreKey({ ...pro, EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY: 'goog_example' })).not.toThrow();
});
