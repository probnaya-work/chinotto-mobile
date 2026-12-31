jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    configure: jest.fn(),
    setLogLevel: jest.fn(),
    setLogHandler: jest.fn(),
    addCustomerInfoUpdateListener: jest.fn(),
    getCustomerInfo: jest.fn(async () => null),
  },
  LOG_LEVEL: { DEBUG: 'DEBUG', ERROR: 'ERROR' },
}));

jest.mock('react-native/Libraries/Utilities/Platform', () => ({
  __esModule: true,
  default: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
}));

import Purchases from 'react-native-purchases';

describe('initRevenueCat on android', () => {
  const key = 'EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY';
  const prev = process.env[key];
  const prevOptIn = process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO;
  const prevPaywall = process.env.EXPO_PUBLIC_ENABLE_PAYWALL;
  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO;
    process.env.EXPO_PUBLIC_ENABLE_PAYWALL = '1';
  });
  afterEach(() => {
    if (prevOptIn === undefined) delete process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO;
    else process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO = prevOptIn;
    if (prevPaywall === undefined) delete process.env.EXPO_PUBLIC_ENABLE_PAYWALL;
    else process.env.EXPO_PUBLIC_ENABLE_PAYWALL = prevPaywall;
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  });

  it('does not configure the SDK from an Android key alone', () => {
    process.env[key] = 'goog_example';
    const { initRevenueCat } = require('../initRevenueCat') as typeof import('../initRevenueCat');
    initRevenueCat();
    expect(Purchases.configure).not.toHaveBeenCalled();
    expect(Purchases.setLogLevel).not.toHaveBeenCalled();
  });

  it('does not ask the SDK for customer info at launch', async () => {
    const { bootstrapRevenueCat } = require('../initRevenueCat') as typeof import('../initRevenueCat');
    await bootstrapRevenueCat();
    expect(Purchases.getCustomerInfo).not.toHaveBeenCalled();
    expect(Purchases.configure).not.toHaveBeenCalled();
  });

  it('only configures the Play store when explicitly enabled with a Play SDK key', () => {
    const { initRevenueCat } = require('../initRevenueCat') as typeof import('../initRevenueCat');
    process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO = '1';
    process.env[key] = 'appl_example';
    initRevenueCat();
    expect(Purchases.configure).not.toHaveBeenCalled();
    process.env[key] = 'goog_example';
    initRevenueCat();
    expect(Purchases.configure).toHaveBeenCalledWith({ apiKey: 'goog_example' });
  });
});
