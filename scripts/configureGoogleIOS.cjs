const { execFileSync } = require('node:child_process');
const path = require('node:path');

if (process.env.EAS_BUILD_PLATFORM === 'android') process.exit(0);
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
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
