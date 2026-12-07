'use strict';

const pilotConfigKeys = [
  'EXPO_PUBLIC_FIREBASE_API_KEY',
  'EXPO_PUBLIC_FIREBASE_APP_ID',
  'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
];

/** @param {NodeJS.ProcessEnv} [env] */
function assertSyncPilotEnv(env = process.env) {
  const project = env.CHINOTTO_SYNC_PILOT_PROJECT_ID?.trim();
  if (!project) return;

  if (project === 'chinotto' || env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim() !== project) {
    throw new Error('[Chinotto Sync Pilot] Select the Firebase configuration for the isolated pilot project.');
  }
  if (env.EXPO_PUBLIC_ENABLE_GOOGLE_SYNC !== '1' || env.EXPO_PUBLIC_ENABLE_PAYWALL !== '0') {
    throw new Error('[Chinotto Sync Pilot] Enable Google Sync and disable the paywall.');
  }

  const required = env.EAS_BUILD_PLATFORM === 'ios'
    ? [...pilotConfigKeys, 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID']
    : pilotConfigKeys;
  const missing = required.filter((key) => !env[key]?.trim());
  if (missing.length) {
    throw new Error(`[Chinotto Sync Pilot] Missing build settings: ${missing.join(', ')}.`);
  }
}

module.exports = { assertSyncPilotEnv };
