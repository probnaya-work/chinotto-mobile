import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  bindAndroidSyncAccount,
  clearAndroidSyncAccount,
  isAndroidSyncAccount,
} from '../androidSyncAccount';

test('only enables sync for the approved UID until account deletion', async () => {
  expect(isAndroidSyncAccount('first')).toBe(false);
  await bindAndroidSyncAccount('first');
  expect(isAndroidSyncAccount('first')).toBe(true);
  await expect(bindAndroidSyncAccount('second')).rejects.toThrow('linked to another cloud account');
  expect(isAndroidSyncAccount('second')).toBe(false);
  expect(await AsyncStorage.getItem('@chinotto/android-sync-account-v1')).toBe('first');
  await clearAndroidSyncAccount();
  await bindAndroidSyncAccount('second');
  expect(isAndroidSyncAccount('second')).toBe(true);
});

test('does not replace the first account when two sign-ins try to bind at once', async () => {
  await clearAndroidSyncAccount();
  const outcomes = await Promise.allSettled([
    bindAndroidSyncAccount('first'),
    bindAndroidSyncAccount('second'),
  ]);
  expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'rejected']);
  expect(isAndroidSyncAccount('first')).toBe(true);
  expect(isAndroidSyncAccount('second')).toBe(false);
});
