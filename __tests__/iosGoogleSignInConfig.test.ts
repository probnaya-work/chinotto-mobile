import fs from 'fs';
import path from 'path';

const read = (file: string) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function plistString(xml: string, key: string) {
  return xml.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`))?.[1];
}

it('registers the App Store Google OAuth callback in native and Expo configuration', () => {
  const { build } = JSON.parse(read('eas.json'));
  const clientId = build['google-sync-candidate'].ios.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const scheme = clientId.split('.').reverse().join('.');
  for (const file of ['GoogleService-Info.plist', 'ios/Chinotto/GoogleService-Info.plist']) {
    const config = read(file);
    expect(plistString(config, 'CLIENT_ID')).toBe(clientId);
    expect(plistString(config, 'REVERSED_CLIENT_ID')).toBe(scheme);
  }

  const native = read('ios/Chinotto/Info.plist');
  const urlSchemes = [...native.matchAll(/<key>CFBundleURLSchemes<\/key>\s*<array>([\s\S]*?)<\/array>/g)]
    .flatMap(([, array]) => [...array.matchAll(/<string>([^<]+)<\/string>/g)].map(([, value]) => value));
  expect(urlSchemes).toEqual(expect.arrayContaining([scheme, 'chinotto', 'com.chinotto.mobile', 'exp+chinotto-mobile']));
  const { expo } = JSON.parse(read('app.json'));
  expect(expo.ios.infoPlist.CFBundleURLTypes).toContainEqual({ CFBundleURLSchemes: [scheme] });
  expect(expo.ios.infoPlist.CFBundleURLTypes).toContainEqual({
    CFBundleURLSchemes: ['chinotto', 'com.chinotto.mobile'],
  });
});
