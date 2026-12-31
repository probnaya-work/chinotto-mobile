/**
 * Android prebuilds with or without `google-services.json`.
 *
 * The file holds the Firebase project's Android identifiers and is supplied per machine,
 * never committed. `@react-native-firebase/app`'s plugin refuses to prebuild Android without
 * it, so `app.config.js` swaps in its iOS half when the file is absent — and must change
 * nothing at all when it is present, which is how release builds are made.
 */

import fs from 'fs';
import path from 'path';

const GOOGLE_SERVICES = path.resolve(__dirname, '..', 'google-services.json');

type ExpoConfig = {
  version: string;
  android: Record<string, unknown>;
  ios: Record<string, unknown>;
  plugins: unknown[];
};

function loadConfig(googleServicesPresent: boolean, version = appJson.version): ExpoConfig {
  const realExists = fs.existsSync;
  const spy = jest
    .spyOn(fs, 'existsSync')
    .mockImplementation((p) =>
      path.resolve(String(p)) === GOOGLE_SERVICES ? googleServicesPresent : realExists(p)
    );
  try {
    let config: ExpoConfig | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      config = require('../app.config.js')({ config: { ...appJson, version } });
    });
    return config!;
  } finally {
    spy.mockRestore();
  }
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const appJson = require('../app.json').expo;

it('uses the Android store version only when the Android build profile supplies it', () => {
  const { build } = require('../eas.json');
  const env = process.env;
  const iosVersion = '3.2.0';
  jest.replaceProperty(process, 'env', { ...env });
  try {
    delete process.env.CHINOTTO_ANDROID_VERSION;
    expect(loadConfig(false, iosVersion).version).toBe(iosVersion);
    expect(build.production.ios.env?.CHINOTTO_ANDROID_VERSION).toBeUndefined();
    Object.assign(process.env, build.production.android.env);
    expect(loadConfig(false, iosVersion).version).toBe('1.0.0');
  } finally {
    jest.restoreAllMocks();
  }
});

describe('android firebase configuration', () => {
  it('requires an isolated Firebase and enabled Google Sync for the internal pilot', () => {
    const { build, submit } = require('../eas.json');
    const pilot = build['sync-pilot'];
    const { assertGoogleSyncBuildEnv } = require('../scripts/syncPilotEnvGuard.cjs');
    const env = {
      ...pilot.env,
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: pilot.env.CHINOTTO_SYNC_PILOT_PROJECT_ID,
      EXPO_PUBLIC_FIREBASE_API_KEY: 'test-key',
      EXPO_PUBLIC_FIREBASE_APP_ID: 'test-app',
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'test-web-client',
    };
    expect(build[pilot.extends].distribution).toBe('internal');
    expect(submit['sync-pilot']).toBeUndefined();
    expect(() => assertGoogleSyncBuildEnv(env)).not.toThrow();
    expect(() => assertGoogleSyncBuildEnv({ ...env, EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'chinotto' }))
      .toThrow('isolated pilot project');
    expect(() => assertGoogleSyncBuildEnv({ ...env, EXPO_PUBLIC_ENABLE_GOOGLE_SYNC: '0' }))
      .toThrow('Enable Google Sync');
    expect(() => assertGoogleSyncBuildEnv({ ...env, EAS_BUILD_PLATFORM: 'ios' }))
      .toThrow('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID');
  });

  it('requires the working Firebase for a Google Sync candidate and keeps the configured paywall', () => {
    const { build, submit } = require('../eas.json');
    const candidate = build['google-sync-candidate'];
    const { assertGoogleSyncBuildEnv } = require('../scripts/syncPilotEnvGuard.cjs');
    const env = {
      ...candidate.env,
      ...candidate.ios.env,
      EAS_BUILD_PLATFORM: 'ios',
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'chinotto',
      EXPO_PUBLIC_FIREBASE_API_KEY: 'test-key',
      EXPO_PUBLIC_FIREBASE_APP_ID: 'test-app',
      EXPO_PUBLIC_ENABLE_PAYWALL: '1',
    };
    expect(candidate.extends).toBe('production');
    expect(candidate.environment).toBe('production');
    expect(submit['google-sync-candidate']).toBeUndefined();
    expect(assertGoogleSyncBuildEnv(env)).toBe('chinotto');
    expect(() => assertGoogleSyncBuildEnv({ ...env, EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'pilot' }))
      .toThrow('for chinotto');
    expect(() => assertGoogleSyncBuildEnv({ ...env, EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: '' }))
      .toThrow('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID');
  });

  it('is exactly app.json when google-services.json is present', () => {
    const config = loadConfig(true);
    expect(config.android).toEqual(appJson.android);
    expect(config.plugins).toContain('@react-native-firebase/app');
    expect(config.plugins).not.toContain('./plugins/withFirebaseAppIosOnly.js');
  });

  it('prebuilds Android without native Firebase when the file is absent', () => {
    const config = loadConfig(false);
    expect(config.android.googleServicesFile).toBeUndefined();
    expect(config.android.package).toBe('com.chinotto.mobile');
    expect(config.plugins).not.toContain('@react-native-firebase/app');
    expect(config.plugins).toContain('./plugins/withFirebaseAppIosOnly.js');
  });

  it('leaves iOS alone either way', () => {
    expect(loadConfig(false).ios).toEqual(appJson.ios);
    expect(loadConfig(true).ios).toEqual(appJson.ios);
  });

  it('keeps the swap in the same place in the plugin order', () => {
    const present = loadConfig(true).plugins;
    const absent = loadConfig(false).plugins;
    expect(absent.indexOf('./plugins/withFirebaseAppIosOnly.js')).toBe(
      present.indexOf('@react-native-firebase/app')
    );
  });

  it('never commits the file itself', () => {
    const ignore = fs.readFileSync(path.resolve(__dirname, '..', '.gitignore'), 'utf8');
    expect(ignore).toMatch(/^\/?google-services\.json$/m);
  });
});

describe('android permissions', () => {
  it('blocks the ones the template adds and the app never uses', () => {
    expect(appJson.android.blockedPermissions).toEqual(
      expect.arrayContaining([
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.WRITE_SETTINGS',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
      ])
    );
  });

  it('blocks Play Billing by default', () => {
    expect(appJson.android.blockedPermissions).toContain('com.android.vending.BILLING');
  });
});

it.each([
  ['android-store', false, false],
  ['android-closed', false, true],
  ['android-pro-test', true, true],
  ['android-pro', true, false],
] as const)('keeps billing and AI environment independent in %s', (profile, billing, sandbox) => {
  const { build } = require('../eas.json');
  function settings(name: string): NodeJS.ProcessEnv {
    const item = build[name];
    return { ...(item.extends && settings(item.extends)), ...item.env, ...item.android?.env };
  }
  const flags = settings(profile);
  const env: NodeJS.ProcessEnv = {
    ...process.env, ...flags, EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android',
    EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'chinotto', EXPO_PUBLIC_FIREBASE_API_KEY: 'test',
    EXPO_PUBLIC_FIREBASE_APP_ID: 'test', EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY: 'goog_example',
  };
  jest.replaceProperty(process, 'env', env);
  try {
    const config = loadConfig(true);
    expect(config.version).toBe('1.0.0');
    expect(flags.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT).toBe(sandbox ? '1' : '0');
    expect(flags.EXPO_PUBLIC_ENABLE_PAYWALL).toBe(billing ? '1' : '0');
    expect(config.android.blockedPermissions).toEqual(billing
      ? appJson.android.blockedPermissions.filter((p: string) => p !== 'com.android.vending.BILLING')
      : appJson.android.blockedPermissions);
    if (billing) {
      delete env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY;
      expect(() => loadConfig(true)).toThrow('Android Pro requires');
    }
  } finally { jest.restoreAllMocks(); }
});

it('allows just the Play Billing permission for a configured Pro build', () => {
  jest.replaceProperty(process, 'env', {
    ...process.env, EXPO_PUBLIC_ENABLE_PAYWALL: '1', EXPO_PUBLIC_ENABLE_ANDROID_PRO: '1',
    EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY: 'goog_example',
  });
  try {
    expect(loadConfig(true).android.blockedPermissions).toEqual(
      appJson.android.blockedPermissions.filter((p: string) => p !== 'com.android.vending.BILLING')
    );
    process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO = '0';
    expect(loadConfig(true).android.blockedPermissions).toContain('com.android.vending.BILLING');
  } finally { jest.restoreAllMocks(); }
});

it('preserves the GL view constructed by Expo at runtime in optimized Android builds', () => {
  const plugin = loadConfig(true).plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === 'expo-build-properties'
  );
  expect(plugin).toEqual([
    'expo-build-properties',
    expect.objectContaining({
      android: expect.objectContaining({
        extraProguardRules: expect.stringContaining('-keep class expo.modules.gl.** { *; }'),
      }),
    }),
  ]);
});
