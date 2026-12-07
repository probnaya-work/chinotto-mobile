import AsyncStorage from '@react-native-async-storage/async-storage';

const ACCOUNT_KEY = '@chinotto/android-sync-account-v1';
let uid: string | null = null;
let loaded = false;
let loading: Promise<void> | undefined;
let writes = Promise.resolve();

export function loadAndroidSyncAccount() {
  if (loaded) return Promise.resolve();
  return loading ??= AsyncStorage.getItem(ACCOUNT_KEY).then((storedUid) => {
    uid = storedUid;
    loaded = true;
  }).finally(() => { loading = undefined; });
}

export function isAndroidSyncAccount(userId: string) {
  return loaded && uid === userId;
}

export async function savedAndroidSyncAccount(): Promise<string | null> {
  await loadAndroidSyncAccount();
  return uid;
}

function writeAccount(update: () => Promise<void>) {
  const next = writes.then(loadAndroidSyncAccount).then(update);
  writes = next.catch(() => {});
  return next;
}

/** Once uploaded, this local Record stays associated with the same cloud profile. */
export function bindAndroidSyncAccount(userId: string) {
  return writeAccount(async () => {
    if (uid === userId) return;
    if (uid !== null) {
      throw new Error('This phone’s Record is linked to another cloud account. Sign in with that Google account.');
    }
    await AsyncStorage.setItem(ACCOUNT_KEY, userId);
    uid = userId;
  });
}

/** Only explicit deletion of the cloud profile releases this association. */
export function clearAndroidSyncAccount() {
  return writeAccount(async () => {
    await AsyncStorage.removeItem(ACCOUNT_KEY);
    uid = null;
  });
}
