import fs from 'node:fs';
import path from 'node:path';
import { IOSConfig } from 'expo/config-plugins';

const root = path.resolve(__dirname, '..');
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;

it('keeps the committed native updater compatible with Expo’s generated fingerprint configuration', async () => {
  const generated = await IOSConfig.Updates.setUpdatesConfigAsync(root, app, {});
  const native = fs.readFileSync(path.join(root, 'ios/Chinotto/Supporting/Expo.plist'), 'utf8');
  expect(generated.EXUpdatesEnabled).toBe(true);
  expect(generated.EXUpdatesRuntimeVersion).toBe('file:fingerprint');
  for (const key of ['EXUpdatesEnabled', 'EXUpdatesRuntimeVersion', 'EXUpdatesURL'] as const) {
    const value = typeof generated[key] === 'boolean' ? '<true/>' : `<string>${generated[key]}</string>`;
    expect(native).toMatch(new RegExp(`<key>${key}</key>\\s*${value}`));
  }
  expect(native).toMatch(/<key>EXUpdatesLaunchWaitMs<\/key>\s*<integer>0<\/integer>/);
  expect(native).not.toContain('EXUpdatesDisableAntiBrickingMeasures');
});

it('isolates preview delivery while retaining the same service environment as the iPhone store build', () => {
  const build = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8')).build;
  const resolve = (name: string): Record<string, unknown> => {
    const { extends: parent, ...own } = build[name];
    return { ...(parent ? resolve(parent) : {}), ...own };
  };
  const preview = resolve('ios-ota-preview');
  const production = resolve('ios-app-store');
  expect(preview.channel).not.toBe(production.channel);
  expect(preview.environment).toBe(production.environment);
  expect(preview.env).toEqual(production.env);
  expect(preview.distribution).toBe('internal');
});
