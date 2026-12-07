const { execFileSync } = require('node:child_process');
const path = require('node:path');

if (process.env.EAS_BUILD_PLATFORM === 'android') process.exit(0);
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
const pilotProject = process.env.CHINOTTO_SYNC_PILOT_PROJECT_ID?.trim();
if (pilotProject) {
  const { assertSyncPilotEnv } = require('./syncPilotEnvGuard.cjs');
  assertSyncPilotEnv({ ...process.env, EAS_BUILD_PLATFORM: 'ios' });
  for (const relativePath of ['../GoogleService-Info.plist', '../ios/Chinotto/GoogleService-Info.plist']) {
    const config = JSON.parse(execFileSync('plutil', [
      '-convert', 'json', '-o', '-', path.resolve(__dirname, relativePath),
    ], { encoding: 'utf8' }));
    if (config.PROJECT_ID !== pilotProject || config.CLIENT_ID !== clientId) {
      throw new Error('[Chinotto Sync Pilot] Use the iOS GoogleService-Info.plist from the pilot Firebase app.');
    }
  }
}
if (process.env.EXPO_PUBLIC_ENABLE_GOOGLE_SYNC !== '1' || !clientId) process.exit(0);
if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
  throw new Error('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID must be the iOS OAuth client ID.');
}

const plist = path.resolve(__dirname, '../ios/Chinotto/Info.plist');
const { CFBundleURLTypes: urlTypes } = JSON.parse(execFileSync('plutil', [
  '-convert', 'json', '-o', '-', plist,
], { encoding: 'utf8' }));
const reversed = clientId.split('.').reverse().join('.');
if (!urlTypes.some(({ CFBundleURLSchemes }) => CFBundleURLSchemes?.includes(reversed))) {
  const entry = `CFBundleURLTypes:${urlTypes.length}`;
  execFileSync('/usr/libexec/PlistBuddy', [
    '-c', `Add :${entry} dict`,
    '-c', `Add :${entry}:CFBundleURLSchemes array`,
    '-c', `Add :${entry}:CFBundleURLSchemes:0 string ${reversed}`,
    plist,
  ]);
}
