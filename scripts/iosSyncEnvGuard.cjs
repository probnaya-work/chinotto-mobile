'use strict';

const firebaseSyncKeys = [
  'EXPO_PUBLIC_FIREBASE_API_KEY',
  'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
  'EXPO_PUBLIC_FIREBASE_APP_ID',
];

/** @param {NodeJS.ProcessEnv} [env] */
function assertIosArchiveHasFirebaseConfig(env = process.env) {
  if (env.PLATFORM_NAME !== 'iphoneos' || env.CONFIGURATION !== 'Release' || env.ACTION !== 'install') {
    return;
  }

  const missing = firebaseSyncKeys.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `[Chinotto] iOS Release archive is missing Firebase sync configuration: ${missing.join(', ')}. ` +
        'Run the archive command with `eas env:exec production` or set the production variables before archiving.'
    );
  }
}

module.exports = { assertIosArchiveHasFirebaseConfig };
