// @ts-check

const path = require('path');

// Load `.env` for native config (`extra`) — Metro may still inline `EXPO_PUBLIC_*` separately; this keeps paywall flag reliable after `expo run:ios` / prebuild.
require('dotenv').config({ path: path.resolve(__dirname, '.env'), quiet: true });

const {
  assertEasPaywallHasStoreKey,
  parseEnableSyncPaywall,
} = require('./scripts/easRevenueCatEnvGuard.cjs');
const { assertIosArchiveHasFirebaseConfig } = require('./scripts/iosSyncEnvGuard.cjs');
const { assertGoogleSyncBuildEnv } = require('./scripts/syncPilotEnvGuard.cjs');

const fs = require('fs');

/**
 * Whether the Android Firebase file `app.json` names is actually present.
 * @param {{ android?: { googleServicesFile?: string } }} expo
 */
function hasAndroidGoogleServicesFile(expo) {
  const file = expo.android?.googleServicesFile;
  return file != null && fs.existsSync(path.resolve(__dirname, file));
}

/** @param {import('expo/config').ConfigContext} context */
module.exports = ({ config: expo }) => {
  // EAS first evaluates the config to obtain the project ID, before loading the production environment.
  if (process.env.CHINOTTO_SYNC_PILOT_PROJECT_ID || process.env.EAS_BUILD === 'true') {
    assertGoogleSyncBuildEnv();
  }
  assertIosArchiveHasFirebaseConfig();
  assertEasPaywallHasStoreKey();

  const includeExperimentalIosHomeWidget = process.env.EXPO_PUBLIC_EXPERIMENTAL_IOS_HOME_WIDGET === '1';

  // `google-services.json` is per-machine and never committed. Without it, Android prebuilds
  // with no native Firebase app rather than not at all — see `plugins/withFirebaseAppIosOnly.js`.
  const androidFirebaseConfigured = hasAndroidGoogleServicesFile(expo);

  const plugins = (expo.plugins ?? [])
    .filter((entry) => {
      const id = Array.isArray(entry) ? entry[0] : entry;
      if (id === 'expo-widgets' && !includeExperimentalIosHomeWidget) {
        return false;
      }
      return true;
    })
    .map((entry) =>
      entry === '@react-native-firebase/app' && !androidFirebaseConfigured
        ? './plugins/withFirebaseAppIosOnly.js'
        : entry
    );

  const { googleServicesFile: _unused, ...androidWithoutFirebase } = expo.android ?? {};
  const baseAndroid = androidFirebaseConfigured ? expo.android : androidWithoutFirebase;
  const playBilling = process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO === '1'
    && parseEnableSyncPaywall(process.env.EXPO_PUBLIC_ENABLE_PAYWALL)
    && process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY?.trim().startsWith('goog_');
  // Keep the default manifest free of billing. Play Billing declares this permission itself.
  const android = playBilling ? {
    ...baseAndroid,
    blockedPermissions: baseAndroid?.blockedPermissions?.filter(p => p !== 'com.android.vending.BILLING'),
  } : baseAndroid;
  const iosGoogleClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (process.env.EXPO_PUBLIC_ENABLE_GOOGLE_SYNC === '1' && iosGoogleClientId) {
    plugins.push([
      'react-native-nitro-google-signin',
      { iosUrlScheme: iosGoogleClientId.split('.').reverse().join('.') },
    ]);
  }

  return {
    ...expo,
    version: process.env.CHINOTTO_ANDROID_VERSION ?? expo.version,
    android,
    plugins,
    extra: {
      ...(expo.extra ?? {}),
      /** Mirrors `EXPO_PUBLIC_ENABLE_PAYWALL` at build time — read in `isPaywallEnabled()` via `expo-constants`. */
      enableSyncPaywall: parseEnableSyncPaywall(process.env.EXPO_PUBLIC_ENABLE_PAYWALL),
    },
  };
};
