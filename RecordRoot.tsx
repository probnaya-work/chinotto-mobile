/**
 * The root of the Record.
 *
 * Wires the platform to `ChinottoApp`: opens the database through the migration ladder,
 * builds the services the app asks for, and renders nothing but the surface.
 *
 * Everything here is adapter work. The one rule it keeps is the app's own: **the record
 * renders as soon as the schema is ready, and nothing else is allowed in front of it.**
 * Fonts, sync, the legacy catch-up and the share extension all resolve behind the surface.
 *
 * The v1 `App.tsx` is deliberately still in the tree. Nothing imports it any more, but it
 * and the v1 stores it reads are what a revert goes back to, so they stay until the
 * desktop/mobile transition is over.
 */

import { useRecordTheme, AppearanceProvider } from './record/ui/appearance';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Linking, NativeModules, Platform, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import Constants from 'expo-constants';
import { useIncomingShare } from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import { ChinottoApp, type Services } from './record/ChinottoApp';
import { nativeRecordPrivacy } from './record/nativePrivacy';
import { recoverInterruptedRestores, cleanupAbandonedRestores } from './record/nativeRestore';
import { cleanupAbandonedExports } from './record/exportTemp';
import { ensureThisDevice, isRevoked, type ThisDevice } from './record/devices';

import { SystemFrame } from './record/ui/systemInsets';
import { capabilitiesFor } from './record/platform';
import type { VoiceEngine } from './record/voice';
import {
  localRecognitionStatus,
  acknowledgeVoiceRecording,
  completedVoiceRecordings,
  discardVoiceCapture,
  voiceJournalSupported,
  requestVoiceCapturePermissions,
  startVoiceCapture,
  stopVoiceCapture,
  subscribeVoiceCapture,
  transcribeVoiceFile,
  voiceCapturePermissionStatus,
} from './src/features/voiceCapture/NativeVoiceCapture';
import type { AudioPlaybackPort } from './record/playback';
import {
  playAudio,
  stopAudio,
  subscribeAudioPlayback,
} from './src/features/audioPlayback/NativeAudioPlayback';
import { getDatabase, lastMigrationReport } from './storage/db';
import { getRuntimeAppVersion, useAppUpdateCheck } from './src/services/appUpdate/useAppUpdateCheck';
import {
  getCurrentAppIconVariantId,
  setCurrentAppIconVariantId,
} from './src/services/icons/appIcon';
import { parseWidgetDeepLink } from './widgets/parseWidgetDeepLink';
import { isFirebaseSyncConfigured } from './sync/firebaseConfig';
import { resolvePushEntryForSync } from './sync/pushEntryForSync';
import { startBackgroundSync } from './sync/syncEngine';
import { signOut as firebaseSignOut } from 'firebase/auth';

import {
  getCachedHasSyncEntitlement,
  loadSubscriptionState,
} from './monetization/subscriptionState';
import { isPaywallEnabled } from './monetization/paywallConfig';
import { openSyncPurchaseFlow } from './monetization/syncPurchaseFlow';
import { AppleUserCanceledError, enableAppleSyncWithFirebase } from './auth/enableAppleSync';
import { createFirebaseAppleCredential } from './auth/appleSignInCredential';
import { createFirebaseGoogleCredential, GoogleUserCanceledError } from './auth/googleSignInCredential';
import { googleOAuthClients } from './auth/googleSyncConfig';
import { assertSyncUser, linkSyncProvider, reauthenticateSyncUser, signInForSync, type SyncProvider } from './auth/mobileSyncIdentity';
import { bindAndroidSyncAccount, clearAndroidSyncAccount, isAndroidSyncAccount, loadAndroidSyncAccount, savedAndroidSyncAccount } from './sync/androidSyncAccount';
import { loadCurrentChinottoOffering } from './src/services/purchases/offerings';
import { restorePurchases } from './src/services/purchases/revenueCat';
import { processSyncQueue } from './sync/syncEngine';
import { flushSyncTombstoneOutbox } from './sync/tombstoneFlush';
import { flushSyncUserThemeOutbox } from './sync/userThemeFlush';
import { backfillLocalThemesToRemote } from './sync/themeSyncBackfill';
import { mirrorChinottoSyncAccessToFirestore } from './sync/firestoreSyncAccessMirror';
import {
  listCloudDevices,
  revokeCloudDevice,
  startCloudDeviceHeartbeat,
  watchCloudDeviceAccess,
} from './sync/firestoreDevices';
import { cloudDeviceAccess, setThisDeviceRevoked, type CloudDeviceAccess } from './sync/deviceRevocation';
import { deleteChinottoAccountForCurrentUser } from './sync/deleteChinottoAccount';
import { AppleUserCanceledError as AppleReauthCanceled } from './auth/appleSignInCredential';
import type { SyncAccountPorts } from './record/useSyncAccount';
import { bootstrapRevenueCat } from './src/services/purchases/initRevenueCat';
import { getOrInitAuth } from './sync/firebaseAuth';
import { isSyncAccessBlocked } from './monetization/syncAccessPolicy';
import { activateRecordSyncUser, storedRecordSyncUser } from './record/syncStorage';
import { runSerializedDb } from './storage/runSerializedDb';
import { insertPendingSyncItem, removePendingSyncItemsForEntry } from './sync/syncQueue';
import { enqueueSyncTombstoneWithDb } from './sync/tombstoneOutbox';
import { addFirestoreIngestSuppressionWithDb } from './sync/ingestSuppression';
import type { RecordDb } from './record/db';
import { nativeReminders } from './record/nativeReminders';

const APP_VERSION = getRuntimeAppVersion();

/** What this phone can do; fixed for the life of the process. */
const GOOGLE_CONFIGURED = googleOAuthClients() !== null;
const ANDROID_GOOGLE_SYNC = Platform.OS === 'android' && GOOGLE_CONFIGURED;
const IOS_GOOGLE_SYNC = Platform.OS === 'ios' && GOOGLE_CONFIGURED;
const CAPABILITIES = capabilitiesFor(Platform.OS, ANDROID_GOOGLE_SYNC);

/**
 * What this device calls itself, for the device list.
 *
 * `deviceName` is what somebody will recognise in a list of two — "Aleks's iPhone" rather
 * than a UUID. When the platform will not say, the honest fallback is the generic noun, not
 * an invented name.
 */
const deviceName = (): string =>
  (Constants.deviceName as string | undefined)?.trim() || `this ${CAPABILITIES.deviceNoun}`;

/**
 * Turning sync on and off, as the shipping app does it.
 *
 * Module-level and stable, so nothing that holds a flow in progress is rebuilt underneath
 * it. Each one is the production call it has always been — the sequence after signing in is
 * the same sequence, in the same order, because it describes what the backend expects
 * rather than what this surface prefers.
 */
const syncAccount: SyncAccountPorts = {
  paywallEnabled: () => !ANDROID_GOOGLE_SYNC && isPaywallEnabled(),
  hasSyncAccess: () => getCachedHasSyncEntitlement(),

  loadPlans: async () => {
    const offering = await loadCurrentChinottoOffering();
    // `null` means the offering could not be read at all, which is different from an
    // offering that exists and sells nothing.
    return offering.ok ? offering.packages : null;
  },

  purchase: (kind, preloaded) =>
    openSyncPurchaseFlow({
      packageKind: kind,
      ...(preloaded.length > 0 ? { preloadedPackages: preloaded } : {}),
    }),

  restore: async () => {
    const info = await restorePurchases();
    // A null `info` means the store was never reached; an entitlement that is still absent
    // after a successful call means there was genuinely nothing to restore.
    return { hasAccess: getCachedHasSyncEntitlement(), reached: info != null };
  },

  signInWithApple: async () => {
    try {
      await enableAppleSyncWithFirebase();
      return 'signed-in';
    } catch (err) {
      if (err instanceof AppleUserCanceledError) return 'cancelled';
      throw err;
    }
  },
  ...(ANDROID_GOOGLE_SYNC ? {
    signInWithGoogle: async () => {
      try {
        const auth = getOrInitAuth();
        const expectedUid = await savedAndroidSyncAccount();
        const user = await signInForSync(auth, 'google.com', createFirebaseGoogleCredential, expectedUid);
        assertSyncUser(auth, user);
        try {
          await bindAndroidSyncAccount(user.uid);
        } catch (error) {
          if (auth.currentUser === user) await firebaseSignOut(auth);
          throw error;
        }
        assertSyncUser(auth, user);
        return 'signed-in' as const;
      } catch (error) {
        if (error instanceof GoogleUserCanceledError) return 'cancelled' as const;
        throw error;
      }
    },
  } : {}),
  ...(IOS_GOOGLE_SYNC ? {
    linkedProviders: () => getOrInitAuth().currentUser?.providerData.map((provider) => provider.providerId) ?? [],
    linkProvider: async (provider) => {
      const getCredential = provider === 'google.com' ? createFirebaseGoogleCredential : createFirebaseAppleCredential;
      try {
        await linkSyncProvider(getOrInitAuth(), provider, getCredential);
      } catch (error) {
        if (!(error instanceof GoogleUserCanceledError || error instanceof AppleUserCanceledError)) throw error;
      }
    },
  } : {}),

  afterSignIn: async () => {
    if (ANDROID_GOOGLE_SYNC) return; // The running background outbox drains the bound account.
    await processSyncQueue(resolvePushEntryForSync());
    await flushSyncTombstoneOutbox();
    await flushSyncUserThemeOutbox();
    await backfillLocalThemesToRemote();
    await mirrorChinottoSyncAccessToFirestore();
  },

  mirrorAccess: (options) => mirrorChinottoSyncAccessToFirestore(options),
  signOut: () => firebaseSignOut(getOrInitAuth()),
};

async function deleteCloudAccount(db: RecordDb): Promise<'deleted' | 'cancelled'> {
  const providers = getOrInitAuth().currentUser?.providerData.map((item) => item.providerId) ?? [];
  const useGoogle = ANDROID_GOOGLE_SYNC ||
    (IOS_GOOGLE_SYNC && providers.includes('google.com') && !providers.includes('apple.com'));
  const reauthenticate = useGoogle
    ? () => reauthenticateSyncUser(getOrInitAuth(), createFirebaseGoogleCredential)
    : undefined;
  try {
    await deleteChinottoAccountForCurrentUser(reauthenticate);
    if (ANDROID_GOOGLE_SYNC) await clearAndroidSyncAccount();
    if (GOOGLE_CONFIGURED) {
      await runSerializedDb(() => db.runAsync('DELETE FROM record_sync_account WHERE id = 1'));
    }
    return 'deleted';
  } catch (error) {
    if (error instanceof AppleReauthCanceled || error instanceof GoogleUserCanceledError) return 'cancelled';
    throw error;
  }
}

/** The native module, behind the narrow interface `record/voice.ts` asks for. */
const voiceEngine: VoiceEngine = {
  start: (options) => startVoiceCapture({ continuous: true, audioFileName: options.audioFileName }),
  stop: () => stopVoiceCapture(),
  discard: discardVoiceCapture,
  completedRecordings: voiceJournalSupported ? completedVoiceRecordings : undefined,
  acknowledgeRecording: voiceJournalSupported ? acknowledgeVoiceRecording : undefined,
  subscribe: (handlers) => subscribeVoiceCapture(handlers),
  localStatus: () => localRecognitionStatus(),
  transcribeFile: (relativePath) => transcribeVoiceFile(relativePath),
};

/**
 * Playing a moment back. A separate native module from the recorder on purpose: recording
 * is the load-bearing path, and nothing about hearing a recording again is allowed to
 * reach into it.
 */
const audioPlayback: AudioPlaybackPort = {
  play: (id, relativePath) => playAudio(id, relativePath),
  stop: () => stopAudio(),
  subscribe: (handlers) => subscribeAudioPlayback(handlers),
};

function RecordRootContent() {
  const { SURFACE } = useRecordTheme();

  const privacy = useMemo(() => CAPABILITIES.systemName === 'ios' ? nativeRecordPrivacy() : undefined, []);
  useEffect(() => {
    try { cleanupAbandonedRestores(); cleanupAbandonedExports(); } catch { /* The next launch retries. */ }
  }, []);
  const [db, setDb] = useState<SQLiteDatabase | null>(null);
  const syncAccountPorts = useMemo<SyncAccountPorts>(() => {
    if (!db || !IOS_GOOGLE_SYNC) return syncAccount;
    const recordDb = db as unknown as RecordDb;
    const signIn = async (provider: SyncProvider) => {
      const getCredential = provider === 'google.com' ? createFirebaseGoogleCredential : createFirebaseAppleCredential;
      try {
        const auth = getOrInitAuth();
        const expectedUid = await runSerializedDb(() => storedRecordSyncUser(recordDb));
        const user = await signInForSync(auth, provider, getCredential, expectedUid);
        assertSyncUser(auth, user);
        await runSerializedDb(() => activateRecordSyncUser(recordDb, user.uid));
        return 'signed-in' as const;
      } catch (error) {
        if (error instanceof AppleUserCanceledError || error instanceof GoogleUserCanceledError) return 'cancelled' as const;
        throw error;
      }
    };
    return {
      ...syncAccount,
      offerBothProviders: true,
      signInWithApple: () => signIn('apple.com'),
      signInWithGoogle: () => signIn('google.com'),
    };
  }, [db]);

  // The real gate, from remote config. `forced` is the one blocking surface the product
  // has, and it is not something to guess at: until this says otherwise, nothing is claimed.
  // Off where no live store listing exists to send anybody to — see `record/platform.ts`.
  const { gate, dismissSoft } = useAppUpdateCheck({ enabled: CAPABILITIES.updateGate });

  const [icon, setIcon] = useState<'dark' | 'light'>('dark');
  useEffect(() => {
    void getCurrentAppIconVariantId().then(setIcon);
  }, []);
  const chooseIcon = useCallback((next: 'dark' | 'light') => {
    setIcon(next);
    void setCurrentAppIconVariantId(next);
  }, []);

  /**
   * Permission state is read without prompting. An unanswered state remains `ask`; the
   * circle raises the system sheet once, separately from recording, and stores its answer.
   */
  /**
   * Whether the subscription state has been read at all.
   *
   * Not the same as "subscribed": until this is true nothing is known, and the sync surface
   * must not claim either way. It gates the paywall the same way it does in the shipping
   * app, so a plan sheet is never drawn against an unread entitlement.
   */
  /** This install's identity. Generated once, never regenerated — see `record/devices.ts`. */
  const [thisDevice, setThisDevice] = useState<ThisDevice | null>(null);
  const [deviceRegistrationRevision, refreshRegisteredDevices] = useReducer((n: number) => n + 1, 0);
  const [pilotDeviceAccess, setPilotDeviceAccess] = useState<CloudDeviceAccess>('checking');

  useEffect(() => {
    if (!thisDevice || !GOOGLE_CONFIGURED) return;
    return watchCloudDeviceAccess(thisDevice.id, setPilotDeviceAccess);
  }, [thisDevice]);

  /**
   * Saying this device is still here, once a minute.
   *
   * The heartbeat is what makes `last seen` a fact rather than a guess, and it is the only
   * thing that writes one. A device that never runs this is simply not listed.
   */
  useEffect(() => {
    if (!thisDevice || !CAPABILITIES.syncSetup) return;
    return startCloudDeviceHeartbeat(
      { ...thisDevice, platform: Platform.OS === 'ios' ? 'iphone' : Platform.OS },
      refreshRegisteredDevices,
      () => {
        if (!GOOGLE_CONFIGURED) return true;
        const user = getOrInitAuth().currentUser;
        return Boolean(user && cloudDeviceAccess(user.uid) === 'active' &&
          (!ANDROID_GOOGLE_SYNC || isAndroidSyncAccount(user.uid)));
      }
    );
  }, [thisDevice, pilotDeviceAccess]);

  const [subscriptionLoaded, setSubscriptionLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      // Local flags first, so the gate is answerable offline; RevenueCat then corrects it.
      await loadSubscriptionState().catch(() => {});
      if (ANDROID_GOOGLE_SYNC) {
        await Promise.allSettled([loadAndroidSyncAccount(), getOrInitAuth().authStateReady()]);
      }
      if (alive) setSubscriptionLoaded(true);
      await bootstrapRevenueCat().catch(() => {});
    })();
    return () => {
      alive = false;
    };
  }, []);

  /**
   * The outbox, emptied on a timer.
   *
   * Capture writes to the queue whether or not anything can send it, which is the point —
   * the record does not wait for a network. This is the other half: it drains when there is
   * one, and does nothing quietly when there is not.
   */
  useEffect(() => {
    if (!db || !CAPABILITIES.syncSetup) return;
    const handle = startBackgroundSync({ pushEntry: resolvePushEntryForSync() });
    return () => handle.stop();
  }, [db]);

  const [micPermission, setMicPermission] = useState<'granted' | 'ask' | 'denied'>('ask');
  useEffect(() => {
    let alive = true;
    void voiceCapturePermissionStatus().then((permission) => {
      if (alive) setMicPermission(permission);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(
    () =>
      subscribeVoiceCapture({
        onStateChange: (state) => {
          if (state === 'listening') setMicPermission('granted');
        },
        onError: (code) => {
          if (code === 'permission_denied') setMicPermission('denied');
        },
      }),
    []
  );

  /** Voice capture can arrive before the Record mounts. */
  const [voiceOnOpen, setVoiceOnOpen] = useState(false);
  useEffect(() => {
    const handle = (url: string | null | undefined) => {
      const action = parseWidgetDeepLink(url);
      if (action?.type === 'capture' && action.mode === 'voice') setVoiceOnOpen(true);
    };
    void Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', (e) => handle(e.url));
    return () => sub.remove();
  }, []);
  const { resolvedSharedPayloads, sharedPayloads, clearSharedPayloads, refreshSharePayloads } =
    useIncomingShare();
  // Resolved payloads carry the title and the selection; the raw ones are the fallback when
  // resolution failed or returned nothing.
  const sharePayloads =
    resolvedSharedPayloads?.length ? resolvedSharedPayloads : sharedPayloads;
  /**
   * Whether the share currently in hand has already been taken.
   *
   * It has to be reset, and the reset is the payloads going empty. `clearSharedPayloads`
   * empties the store the extension writes into, but not the hook's own copy of it — so
   * this is only true once the hook has re-read the store and found nothing, which is why
   * `onShareHandled` asks it to. Without that re-read the hook sat holding the last share
   * forever: the second thing shared into a running Chinotto never looked like an arrival,
   * and sharing the same page twice never did either.
   */
  const handledShare = useRef(false);
  const [shareSeen, setShareSeen] = useState(0);

  useEffect(() => {
    if (!sharePayloads || sharePayloads.length === 0) handledShare.current = false;
  }, [sharePayloads]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      // `getDatabase` runs the ladder. Nothing renders before it resolves, because a
      // surface drawn against the wrong schema would be worse than a blank field.
      const opened = await getDatabase();
      await recoverInterruptedRestores(opened);
      if (!alive) return;
      setDb(opened);
      const registered = await ensureThisDevice(opened as unknown as RecordDb, {
        newId: randomUUID,
        deviceName: () => deviceName(),
        now: Date.now,
      });
      if (alive) setThisDevice(registered);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const services: Services | null = useMemo(() => {
    if (!db) return null;
    const asRecordDb = db as unknown as RecordDb;
    const configured = CAPABILITIES.syncSetup && isFirebaseSyncConfigured();

    return {
      db: asRecordDb,
      firstLaunchIntro: CAPABILITIES.systemName === 'ios' && lastMigrationReport()?.returnIntroPending === true,
      privacy,
      reminderNotifications: nativeReminders,
      voiceEngine,
      newId: randomUUID,
      deviceName: () => deviceName(),

      update: {
        soft: gate?.kind === 'soft',
        forced: gate?.kind === 'forced',
        version: APP_VERSION,
        // What the store has, from remote config. `version` above is what is running;
        // the two are never the same number when an update is being offered.
        availableVersion: gate?.latestVersion ?? null,
      },
      onDismissSoftUpdate: dismissSoft,
      openStore: () => {
        const url = gate?.storeUrl;
        if (url) void Linking.openURL(url);
      },
      openSystemSettings: () => void Linking.openSettings(),

      microphonePermission: () => micPermission,
      requestVoicePermission: async () => {
        const permission = await requestVoiceCapturePermissions();
        setMicPermission(permission);
        return permission;
      },
      subscriptionLoaded,
      syncAccount: syncAccountPorts,
      deleteAccount: () => deleteCloudAccount(asRecordDb),
      revokeDevice: revokeCloudDevice,
      // Only where playback exists — `RecordApp` does not offer what is absent.
      audio: CAPABILITIES.playback ? audioPlayback : undefined,
      capabilities: CAPABILITIES,

      icon,
      onPickIcon: chooseIcon,
      voiceOnOpen,
      onVoiceOnOpenHandled: () => setVoiceOnOpen(false),
      shareInbox: NativeModules.ChinottoShareInbox,

      // An empty list is not a share. It is what the hook holds from the moment it mounts,
      // and passing it on as one was enough to lose every share the app ever received:
      // the intake took the nothing, found nothing in it, and said it had been handled —
      // once, at launch, permanently. Everything shared afterwards arrived already spent.
      incomingShare:
        handledShare.current || !sharePayloads?.length ? null : sharePayloads,
      onShareHandled: () => {
        handledShare.current = true;
        clearSharedPayloads?.();
        // Reading the now-empty store back is what lets the next share be a share.
        void refreshSharePayloads?.();
        setShareSeen((n) => n + 1);
      },

      syncPorts: {
        configured: () => configured,
        currentUserId: () => {
          if (!configured) return null;
          const user = getOrInitAuth().currentUser;
          if (!user || user.isAnonymous || (ANDROID_GOOGLE_SYNC && !isAndroidSyncAccount(user.uid))) return null;
          return user.uid;
        },
        blockedByPaywall: () => isSyncAccessBlocked(),
        deviceAccess: GOOGLE_CONFIGURED ? () => {
          const user = getOrInitAuth().currentUser;
          return user ? cloudDeviceAccess(user.uid) : 'checking';
        } : undefined,
        // Connectivity is genuinely unknown without a reachability check, and "unknown" is
        // not "offline". The surface draws nothing rather than claiming either.
        online: () => null,
        pendingCount: async () => {
          const row = await asRecordDb.getFirstAsync<{ n: number }>(
            `SELECT COUNT(*) AS n FROM (
              SELECT json_extract(payload, '$.id') AS id FROM sync_queue WHERE status = 'pending'
              UNION SELECT s.fragment_id FROM record_sync_state s
                JOIN fragments f ON f.id = s.fragment_id WHERE s.dirty = 1 AND f.removed_at IS NULL AND TRIM(f.body) <> ''
            )`
          );
          return row?.n ?? 0;
        },
        failedCount: async () => {
          const row = await asRecordDb.getFirstAsync<{ n: number }>(
            `SELECT COUNT(*) AS n FROM record_sync_state s JOIN fragments f ON f.id = s.fragment_id
              WHERE s.dirty = 1 AND s.error IS NOT NULL AND f.removed_at IS NULL`
          );
          return row?.n ?? 0;
        },
        devices: async () => {
          const rows = await listCloudDevices();
          // Reading the list is also how this device learns it has been removed. Nothing
          // else tells it, and it must stop sending rather than wait to be told twice.
          if (!GOOGLE_CONFIGURED && rows && thisDevice) setThisDeviceRevoked(isRevoked(rows, thisDevice.id));
          return rows;
        },
        thisDeviceId: () => thisDevice?.id ?? null,
        signInExpired: () => false,
        signInExpiredWhen: () => null,
      },

      legacy: configured
        ? {
            enqueue: async (_d, entry) => {
              await insertPendingSyncItem(db, entry);
            },
            dequeue: async (_d, id) => {
              await removePendingSyncItemsForEntry(db, id);
            },
            tombstone: async (_d, id) => {
              await addFirestoreIngestSuppressionWithDb(db, id);
              await enqueueSyncTombstoneWithDb(db, id);
            },
          }
        : undefined,
    };
    // `shareSeen` is in the deps so the payload clears once it has been taken.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    db,
    syncAccountPorts,
    sharePayloads,
    shareSeen,
    gate,
    dismissSoft,
    icon,
    chooseIcon,
    voiceOnOpen,
    micPermission,
    subscriptionLoaded,
    thisDevice,
    pilotDeviceAccess,
    // Reread the device list after the server acknowledges this install's first check-in.
    deviceRegistrationRevision,
  ]);

  // The ink field, from the first frame, so there is never a white flash before the record.
  if (!services) return <View style={{ flex: 1, backgroundColor: SURFACE }} />;

  return (
    <SystemFrame>
      <ChinottoApp services={services} />
    </SystemFrame>
  );
}

export default function RecordRoot() {
  return <AppearanceProvider><RecordRootContent /></AppearanceProvider>;
}
