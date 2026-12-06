const { assertIosArchiveHasFirebaseConfig } = require('../iosSyncEnvGuard.cjs');

const archive = { PLATFORM_NAME: 'iphoneos', CONFIGURATION: 'Release', ACTION: 'install' };
const firebase = {
  EXPO_PUBLIC_FIREBASE_API_KEY: 'client-key',
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'test-project',
  EXPO_PUBLIC_FIREBASE_APP_ID: 'test-app',
};

it.each(Object.keys(firebase))('rejects a Release archive without %s', (key) => {
  expect(() => assertIosArchiveHasFirebaseConfig({ ...archive, ...firebase, [key]: ' ' })).toThrow(key);
});

it('allows an archive with all three Firebase settings', () => {
  expect(() => assertIosArchiveHasFirebaseConfig({ ...archive, ...firebase })).not.toThrow();
});

it.each([
  { PLATFORM_NAME: 'iphonesimulator' },
  { CONFIGURATION: 'Debug' },
  { ACTION: 'build' },
])('permits local-only builds and simulators (%j)', (override) => {
  expect(() => assertIosArchiveHasFirebaseConfig({ ...archive, ...override })).not.toThrow();
});
