/**
 * The app.
 *
 * Boots the database through the migration ladder, builds the store and the legacy bridge,
 * and mounts the record with every other surface over it. There is no navigator: settings,
 * sync, the share sheet, the widget preview and the update gate are overlays on one place.
 *
 * Boot order matters and is deliberate:
 *
 *   1. the database opens and migrates — nothing else can run before the schema is right;
 *   2. the record renders **immediately**, with the capture field mounted and focused, so
 *      typing is possible before anything else has finished;
 *   3. removals whose undo window elapsed while the app was closed are published;
 *   4. the legacy catch-up and the sync read happen in the background, where they belong,
 *      and so do finishing the erasure of removed voice moments and reading back recordings
 *      that are still waiting for words.
 *
 * Nothing in 3 or 4 is allowed to block 2. That is the golden rule, expressed as an ordering.
 */

import { useRecordTheme } from './ui/appearance';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Platform, StyleSheet, View } from 'react-native';
import * as Font from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';

import { RecordApp, type ReminderOpenRequest } from './RecordApp';
import { protectRecordStore, type RecordPrivacy } from './privacy';
import { usePrivacy } from './usePrivacy';
import { nativeWatchInbox, retainWatchAudio } from './nativeWatchInbox';
import { createWatchIntake } from './watchIntake';
import type { VoiceCaptureDisplayState } from './ui/Edge';
import { Settings, settingsCopy, type SettingsPage } from './ui/Settings';
import { NotificationSettings, ScheduledReminders } from './ui/NotificationSettings';
import { ShareSurface, metBeforeLabel } from './ui/ShareSurface';
import { contactInvitationFromUrl, type SharedEntry } from '../sync/contactSharing';
import { ContactInvitationGate, Contacts } from './ui/Contacts';
import { getOrInitAuth } from '../sync/firebaseAuth';
import { SyncSheet } from './ui/SyncSheet';
import { ForcedUpdate, WidgetPreview } from './ui/WidgetPreview';
import { QuietHomeGuide } from './ui/QuietHomeGuide';
import { Quiet } from './ui/Quiet';
import { FirstLaunchLockup } from './ui/Launch';
import { ReturnIntro } from './ui/return-intro';
import { RETURN_INTRO_META_KEY, setMeta } from './migrate';
import { dismissKeyboard } from './ui/useKeyboardInset';
import { FONT_ASSETS } from './ui/type';

import { createBridge, type RecordBridge } from './bridge';
import { sweepRemovedVoice } from './erasure';
import { deleteRecordFile, listRetainedAudio, recordFileExists } from './files';
import { exportLocalRecord } from './export';
import { RestoreArchive } from './ui/RestoreArchive';
import { formatStorage, retainedAudioBytes } from './storage';
import { createTranscriptRetry } from './transcripts';
import type { AudioPlaybackPort } from './playback';
import { createRecordStore, type RecordStore } from './store';
import { createVoiceCapture, finalAudioFailure, type VoiceEngine } from './voice';
import { createRecordingMeter } from './recording-meter';
import { readShare, type ShareIntake, type SharePayloadLike } from './share';
import { createShareIntake, type ShareInboxPort } from './shareIntake';
import { useSyncSurface, type SyncPorts } from './useSyncSurface';
import { initAnalyticsOptIn, isOptIn, setOptIn, setUmami } from '../analytics/analytics';
import { loadFeedbackPreference, thoughtLanded } from './feedback';
import { useSyncDeepLink } from '../linking/useSyncDeepLink';
import { isSyncDeepLinkUrl } from '../linking/syncDeepLink';
import { isFirebaseSyncConfigured } from '../sync/firebaseConfig';
import { useSyncAccount, type SyncAccountPorts } from './useSyncAccount';
import type { ChinottoPackageKind } from '../src/services/purchases/constants';
import { shouldRunMobileFirestoreIngest } from '../sync/ingestGate';
import { startMobileFirestoreIngest } from '../sync/firestoreIngest';
import {
  createDebouncedRemoteIngestNotifier,
  REMOTE_INGEST_AFTER_SYNC_MODAL_MS,
} from '../sync/remoteIngestStreamNotify';
import { refreshWidgetThoughtsFromLocalDb } from '../widgets/widgetThoughtsBridge';
import { parseWidgetDeepLink } from '../widgets/parseWidgetDeepLink';
import { firstLine, type Material } from './model/material';
import { dayLabel, fmtTime, monthLabel } from './model/time';
import { urlKey } from './urlKey';
import { appBackStep } from './back';
import { capabilitiesFor, type PlatformCapabilities } from './platform';
import type { RecordDb } from './db';
import { createReminders, type ReminderNotifications, type Reminders } from './reminders';
import { createReturnAlerts, RETURN_ALERT_PREFIX, type ReturnAlerts } from './returnAlerts';

export type Services = {
  db: RecordDb;
  firstLaunchIntro?: boolean;
  privacy?: RecordPrivacy;
  reminderNotifications?: ReminderNotifications;
  voiceEngine: VoiceEngine;
  syncPorts: SyncPorts;
  newId: () => string;
  deviceName: () => string;
  /** From `resolveUpdateGate`. */
  update: {
    soft: boolean;
    forced: boolean;
    /** The running app version. */
    version: string;
    /** The version the store has, or null when no update is on offer. */
    availableVersion: string | null;
  };
  onDismissSoftUpdate: () => void;
  openStore: () => void;

  /** The home-screen icon, which is a real system setting rather than a preference. */
  icon: 'dark' | 'light';
  onPickIcon: (icon: 'dark' | 'light') => void;

  /** The widget's `mode=voice` deep link: open listening rather than typing. */
  voiceOnOpen: boolean;
  onVoiceOnOpenHandled: () => void;
  openSystemSettings: () => void;
  microphonePermission: () => 'granted' | 'ask' | 'denied';
  requestVoicePermission: () => Promise<'granted' | 'denied'>;
  /** False until the entitlement has been read at all — which is not the same as unsubscribed. */
  subscriptionLoaded: boolean;
  /** Turning sync on and off: the store, Apple, and the work that follows signing in. */
  syncAccount: SyncAccountPorts;
  /** Deletes the cloud copy and the account behind it. `cancelled` when Apple was dismissed. */
  deleteAccount: () => Promise<'deleted' | 'cancelled'>;
  /** Removes another device from the record. False when it did not happen. */
  revokeDevice: (deviceId: string) => Promise<boolean>;
  /** Playing retained audio back. Omitted where the platform cannot, and then it is not offered. */
  audio?: AudioPlaybackPort;
  /** Payloads from the share extension, or null when the app was not opened by one. */
  incomingShare: SharePayloadLike[] | null;
  onShareHandled: () => void;
  shareInbox?: ShareInboxPort;
  /** What this phone can do. Defaults to the platform's own answer. */
  capabilities?: PlatformCapabilities;
  /** The legacy sync hooks the bridge needs. Omitted when sync is not configured. */
  legacy?: {
    enqueue: (db: RecordDb, entry: { id: string; text: string; createdAt: string }) => Promise<void>;
    dequeue: (db: RecordDb, id: string) => Promise<void>;
    tombstone: (db: RecordDb, id: string) => Promise<void>;
  };
};

type Surface =
  | { kind: 'record' }
  | { kind: 'settings'; page: SettingsPage }
  | { kind: 'widget' };

export function ChinottoApp({ services }: { services: Services }) {
  const { SURFACE } = useRecordTheme();

  const protection = usePrivacy(services.privacy);
  const readAllowed = protection.ready && !protection.locked;
  const capabilities = services.capabilities ?? capabilitiesFor(Platform.OS);
  const [fontsReady, setFontsReady] = useState(false);
  const [splashHidden, setSplashHidden] = useState(false);
  const coldStart = useRef(AppState.currentState !== 'background').current;
  const firstLaunch = useRef(coldStart && services.firstLaunchIntro === true).current;
  const [introAvailable, setIntroAvailable] = useState(firstLaunch);
  const [introLockupFinished, setIntroLockupFinished] = useState(false);
  const [initialLinkReady, setInitialLinkReady] = useState(!firstLaunch);
  const closeIntro = useCallback(() => setIntroAvailable(false), []);
  const finishIntroLockup = useCallback(() => setIntroLockupFinished(true), []);
  const [surface, setSurface] = useState<Surface>({ kind: 'record' });
  const [contactPicker, setContactPicker] = useState<{ uid: string; name: string; entry?: SharedEntry; invitation?: string } | null>(null);
  const [pendingInvitation, setPendingInvitation] = useState<string | null>(null);
  const invitationSignIn = useRef(false);
  const closeContacts = useCallback(() => setContactPicker(null), []);
  const [quietRequest, setQuietRequest] = useState(0);
  const [quietPanel, setQuietPanel] = useState<'guide' | 'capture' | null>(null);
  const quietOpen = quietPanel !== null;
  const settingsVisible = surface.kind === 'settings' && !quietOpen;
  useLayoutEffect(() => {
    if (settingsVisible) dismissKeyboard();
  }, [settingsVisible]);
  const [captureRequest, setCaptureRequest] = useState(0);
  const openRecordFromIntro = useCallback(() => {
    closeIntro();
    void setMeta(services.db, RETURN_INTRO_META_KEY, 'finished').catch(() => {});
    setCaptureRequest((request) => request + 1);
  }, [closeIntro, services.db]);
  const [share, setShare] = useState<ShareIntake | null>(null);
  const [shareWords, setShareWords] = useState('');
  const notifications = services.reminderNotifications;
  const reminders = useMemo(() => notifications
    ? createReminders(services.db, notifications, services.newId) : undefined,
    [notifications, services.db, services.newId]);
  const returnAlerts = useMemo(() => notifications
    ? createReturnAlerts(services.db, notifications, services.newId) : undefined,
    [notifications, services.db, services.newId]);
  const [returnAlertsChanged, setReturnAlertsChanged] = useState(0);
  const [reminderRequest, setReminderRequest] = useState<ReminderOpenRequest | null>(null);
  const [remindersChanged, setRemindersChanged] = useState(0);
  useEffect(() => {
    if (!notifications || !reminders) return;
    const refresh = () => { void reminders.reconcile().catch(() => {}); };
    const unsubscribe = notifications.subscribe((id) => {
      closeIntro();
      setQuietPanel(null);
      setReminderRequest({ id, source: id.startsWith(RETURN_ALERT_PREFIX) ? 'return-alert' : 'notification' });
      setSurface({ kind: 'record' });
    });
    refresh();
    const activity = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => { unsubscribe(); activity.remove(); };
  }, [closeIntro, notifications, reminders]);
  const reminderHandled = useCallback((request: ReminderOpenRequest, consume: boolean) => {
    setReminderRequest((current) => current === request ? null : current);
    if (request.source === 'notification' || request.source === 'return-alert') notifications?.acknowledge(request.id);
    if (consume) void reminders?.consume(request.id).then(() => setRemindersChanged((n) => n + 1)).catch(() => {});
  }, [notifications, reminders]);

  const [shareMetBefore, setShareMetBefore] = useState('first time here');

  /**
   * Off until storage says otherwise, and off for good if storage cannot be read.
   *
   * The preference is the analytics module's own, not a second copy kept here — a toggle
   * that remembered a different answer from the thing it governs would be the worst of both.
   */
  const [analyticsOn, setAnalyticsOn] = useState(false);
  useEffect(() => {
    void loadFeedbackPreference();
    setUmami(
      process.env.EXPO_PUBLIC_UMAMI_URL?.trim() || null,
      process.env.EXPO_PUBLIC_UMAMI_WEBSITE_ID?.trim() || null
    );
    let alive = true;
    void initAnalyticsOptIn().then((on) => {
      if (alive) setAnalyticsOn(on);
    });
    return () => {
      alive = false;
    };
  }, []);

  const toggleAnalytics = useCallback(() => {
    const next = !isOptIn();
    setOptIn(next);
    setAnalyticsOn(next);
  }, []);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  const [recording, setRecording] = useState<VoiceCaptureDisplayState | null>(null);
  const [recordingMeter] = useState(createRecordingMeter);
  const [voiceIssue, setVoiceIssue] = useState<string | null>(null);
  useEffect(() => {
    if (!voiceIssue) return;
    const timeout = setTimeout(() => setVoiceIssue(null), 7000);
    return () => clearTimeout(timeout);
  }, [voiceIssue]);
  const recordingStartedAt = useRef(0);
  const readbackActivity = useRef({
    foreground: !AppState.currentState || AppState.currentState === 'active',
    recording: false,
    typing: false,
  });
  const typingIdleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A recogniser may close a phrase with an empty event after useful partials. Keep the
  // last words independently of the rendered state so neither the veil nor persistence can
  // be blanked by that boundary.
  const recordingTranscript = useRef('');

  // Remote ingest, restores and writes affecting multiple rows still refresh the full Record.
  const [changedAt, setChangedAt] = useState(0);
  const [widgetChangedAt, setWidgetChangedAt] = useState(0);
  const fragmentListeners = useMemo(() => new Set<(id: string) => void>(), [services.db]);
  const subscribeToFragments = useCallback((listener: (id: string) => void) => {
    fragmentListeners.add(listener);
    return () => { fragmentListeners.delete(listener); };
  }, [fragmentListeners]);

  const store: RecordStore = useMemo(
    () =>
      createRecordStore(services.db, {
        newId: services.newId,
        onChanged: (id, scope) => {
          void bridge.mirrorFragment(id);
          if (scope === 'fragment') fragmentListeners.forEach((listen) => listen(id));
          else setChangedAt((n) => n + 1);
          setWidgetChangedAt((n) => n + 1);
        },
      }),
    // `bridge` is created below and referenced lazily inside the callback, which is safe
    // because `onChanged` cannot fire before the first write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [services.db, services.newId, fragmentListeners]
  );

  const surfaceStore = useMemo(() => services.privacy
    ? protectRecordStore(store, services.privacy.canRead, () => { const current = services.privacy!.snapshot(); return current.enabled ? current.epoch : 0; })
    : store, [store, services.privacy]);

  useEffect(() => {
    if (readAllowed) return;
    services.audio?.stop();
    setSurface({ kind: 'record' });
    setShareMetBefore('');
  }, [readAllowed, services.audio]);

  const bridge: RecordBridge = useMemo(
    () =>
      createBridge(services.db, {
        ...services.legacy,
        // A removal that can no longer be brought back takes its recording with it.
        deleteAudio: deleteRecordFile,
        // The widget shows recent text, and a published removal is text that has gone.
        onPublished: () => setChangedAt((n) => n + 1),
      }),
    [services.db, services.legacy]
  );

  /**
   * Once per launch, in the background: erasure that earlier builds never did, or that was
   * interrupted between the database and the disk. Only what is provably removed for good
   * is touched — see `record/erasure.ts`.
   */
  useEffect(() => {
    void sweepRemovedVoice(services.db, {
      listAudio: listRetainedAudio,
      deleteAudio: deleteRecordFile,
    }).then((report) => {
      if (__DEV__ && (report.erased || report.deletedFiles || report.keptUnproven.length)) {
        console.info('[Record] removed voice sweep', report);
      }
    });
  }, [services.db]);

  /**
   * The voice controller holds the recording that is currently happening — the id the file
   * was opened under, and the path it is being written to. It must therefore outlive
   * anything that is not a new database.
   *
   * It used to be rebuilt whenever `bridge` was, and `bridge` is rebuilt whenever the
   * services object is — which happens the moment the microphone permission becomes known.
   * That moment is the start of the first recording of every launch. So the controller was
   * replaced underneath the recording it was holding, the replacement had no pending id,
   * and when the audio finished it settled into nothing: a file on disk, and no moment.
   *
   * Mirroring happens through the store's `onChanged` callback.
   */
  const voice = useMemo(
    () =>
      createVoiceCapture({
        store,
        engine: services.voiceEngine,
        newId: services.newId,
      }),
    [store, services.voiceEngine, services.newId]
  );

  /**
   * Recordings waiting for words, read back on this iPhone when it can — see
   * `record/transcripts.ts`. Only where the platform offers local recognition at all —
   * never on a phone without voice, where the native module is absent by design.
   */
  const transcripts = useMemo(() => {
    const { localStatus, transcribeFile } = services.voiceEngine;
    if (!capabilities.voice || !localStatus || !transcribeFile) return null;
    return createTranscriptRetry({
      db: services.db,
      store,
      status: localStatus,
      transcribe: transcribeFile,
      fileExists: recordFileExists,
      canWork: () => {
        const { foreground, recording: voiceActive, typing } = readbackActivity.current;
        return foreground && !voiceActive && !typing;
      },
    });
  }, [capabilities.voice, services.db, services.voiceEngine, store]);

  const markCaptureInput = useCallback(() => {
    if (!transcripts) return;
    readbackActivity.current.typing = true;
    if (typingIdleTimer.current) clearTimeout(typingIdleTimer.current);
    typingIdleTimer.current = setTimeout(() => {
      typingIdleTimer.current = null;
      readbackActivity.current.typing = false;
      transcripts.resumeAfterInteraction();
    }, 600);
  }, [transcripts]);

  useEffect(() => {
    if (!transcripts) return;
    const run = () => void transcripts.run();
    // Not in the launch's way: the record is up and typing works before this asks anything.
    const first = setTimeout(run, 4000);
    const sub = AppState.addEventListener('change', (state) => {
      readbackActivity.current.foreground = state === 'active';
      if (state === 'active') transcripts.resume();
    });
    return () => {
      clearTimeout(first);
      if (typingIdleTimer.current) clearTimeout(typingIdleTimer.current);
      typingIdleTimer.current = null;
      readbackActivity.current.typing = false;
      sub.remove();
    };
  }, [transcripts]);

  const watchIntake = useMemo(() => nativeWatchInbox
    ? createWatchIntake({ inbox: nativeWatchInbox, store, retainAudio: retainWatchAudio })
    : null, [store]);

  useEffect(() => {
    if (!nativeWatchInbox || !watchIntake) return;
    const run = () => {
      void watchIntake.run()
        .then((imported) => { if (imported) transcripts?.resume(); })
        .catch(() => { /* The inbox remains on disk for the next foreground or delivery. */ });
    };
    const unsubscribe = nativeWatchInbox.subscribe(run);
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    run();
    return () => {
      unsubscribe();
      foreground.remove();
    };
  }, [transcripts, watchIntake]);

  const sync = useSyncSurface(services.syncPorts, bridge);
  const account = useSyncAccount(services.syncAccount, () => void sync.refresh());

  /**
   * Opening the sheet with sync off starts the flow; opening it when sync is on is just
   * looking at it. Closing always puts the flow away, so a half-finished purchase is not
   * waiting behind the sheet the next time it is opened.
   */
  const openSync = useCallback(() => {
    if (!capabilities.syncSetup) return;
    sync.setOpen(true);
    if (sync.state === 'off') void account.begin();
    else void sync.refresh().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capabilities.syncSetup, sync.state, sync.setOpen, sync.refresh, account.begin]);

  /* --------------------------------------------------------------------- fonts */

  useEffect(() => {
    let alive = true;
    void Font.loadAsync(FONT_ASSETS)
      .catch(() => {
        // A missing face should look wrong, not render nothing: the record still opens.
      })
      .finally(() => {
        if (alive) setFontsReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  /**
   * Hand off the native splash to the lockup or Record after the launch surface has painted.
   *
   * `index.ts` holds it, because on its own it goes on the first JS frame — which is the
   * record with no fonts and no lockup yet, a blank screen between the splash's mark and
   * the animation of the same mark.
   *
   * On a pending intro, also let the initial route and privacy state settle before handing
   * over. This prevents a frame of the Record from showing before the intro.
   *
   * The timeout is not a nicety. A splash that never leaves is worse than the seam it was
   * covering, so if the fonts never settle it comes down anyway.
   */
  const splashHandoffReady = fontsReady
    && (!introAvailable || (initialLinkReady && protection.ready) || services.update.forced);
  useEffect(() => {
    let done = false;
    const hide = () => {
      if (done) return;
      done = true;
      void SplashScreen.hideAsync().catch(() => {}).then(() => setSplashHidden(true));
    };
    const bailout = setTimeout(hide, 4000);
    let second = 0;
    const first = requestAnimationFrame(() => {
      if (!splashHandoffReady) return;
      second = requestAnimationFrame(hide);
    });
    return () => {
      clearTimeout(bailout);
      cancelAnimationFrame(first);
      if (second) cancelAnimationFrame(second);
    };
  }, [splashHandoffReady]);

  /* --------------------------------------------------------------- the catch-up */

  useEffect(() => {
    // Deliberately after first paint, and deliberately not awaited by anything on screen.
    const id = setTimeout(() => {
      void bridge.mirrorCatchUp().catch(() => {});
      void sync.refresh().catch(() => {});
    }, 1200);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge]);

  /**
   * `chinotto://sync` — the link the desktop app shows as a QR when it wants this phone.
   *
   * The hook holds the intent until the record is actually up, so a link followed from a
   * cold start opens the sheet once the surface exists rather than into nothing. The
   * desktop session id travels with it and is stashed by the hook, which is what lets the
   * mac see the access mirror without being signed in yet.
   */
  useSyncDeepLink({
    enabled: Platform.OS === 'ios' && isFirebaseSyncConfigured(),
    phase: 'main',
    dbReady: true,
    subscriptionLoaded: services.subscriptionLoaded,
    onSyncDeepLink: () => { closeIntro(); openSync(); },
  });

  /* ------------------------------------------------------------------ incoming */

  /**
   * What other devices send, brought into the Record.
   *
   * Ingest writes into `entries`, because that is the protocol the deployed Firestore
   * contract and the desktop bridge both speak; `projectCatchUp` is what carries it across.
   * Without this the phone could send and never receive, which is half a sync.
   *
   * Paused while the sync sheet is open, as in the shipping app: material arriving under
   * somebody's hands while they are deciding whether to turn sync on is a surface moving
   * for reasons they cannot see.
   */
  useEffect(() => {
    if (
      sync.state === 'checking' || sync.state === 'revoked' ||
      !shouldRunMobileFirestoreIngest({
        dbReady: true,
        subscriptionLoaded: services.subscriptionLoaded,
        syncModalVisible: sync.open,
      })
    ) {
      return;
    }

    let stop: (() => void) | undefined;
    const notifier = createDebouncedRemoteIngestNotifier(() => {
      void (async () => {
        await bridge.projectCatchUp();
        void reminders?.reconcile().catch(() => {});
        // The notifier also includes metadata changes already applied to the Record.
        setChangedAt((n) => n + 1);
      })();
    });

    // Attached after the sheet's dismissal has finished, so the record does not move while
    // it is still animating away.
    const attach = setTimeout(() => {
      stop = startMobileFirestoreIngest(() => notifier.notify());
    }, REMOTE_INGEST_AFTER_SYNC_MODAL_MS);

    return () => {
      clearTimeout(attach);
      notifier.flush();
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services.subscriptionLoaded, sync.open, sync.state, bridge, reminders]);

  /**
   * The home widget shows the last few thoughts, and reads them from the legacy table the
   * bridge already keeps current. So it is refreshed whenever the record changes, rather
   * than being given a second source that could disagree with the first.
   */
  useEffect(() => {
    // `sync.state === 'on'` and nothing else: the tile's dot says sync is live, not that a
    // push succeeded. Connecting, offline and error all leave it unlit.
    void refreshWidgetThoughtsFromLocalDb(sync.state === 'on').catch(() => {});
  }, [changedAt, widgetChangedAt, sync.state]);

  /* --------------------------------------------------------------------- voice */

  useEffect(() => {
    if (!services.voiceEngine.completedRecordings) return;
    let active = true;
    const recover = () => {
      void voice.recoverCompleted().then(({ saved, finishedActive, failed }) => {
        if (!active) return;
        if (finishedActive && !voice.hasCaptureInFlight()) {
          recordingTranscript.current = '';
          readbackActivity.current.recording = false;
          setRecording(null);
        }
        if (saved) transcripts?.wake();
        if (failed) setVoiceIssue('Could not restore a recording. Try reopening Chinotto.');
      }).catch(() => {
        if (active) setVoiceIssue('Could not check for recordings to restore. Try reopening Chinotto.');
      });
    };
    const first = setTimeout(() => {
      if (!AppState.currentState || AppState.currentState === 'active') recover();
    }, 1200);
    const state = AppState.addEventListener('change', (next) => { if (next === 'active') recover(); });
    return () => { active = false; clearTimeout(first); state.remove(); };
  }, [services.voiceEngine, voice, transcripts]);

  useEffect(() => {
    return services.voiceEngine.subscribe({
      onStateChange: (state) => {
        if (state !== 'listening') return;
        recordingStartedAt.current = Date.now();
        setRecording((current) =>
          current?.phase === 'starting'
            ? { ...current, phase: 'listening', seconds: 0 }
            : current
        );
      },
      onLevel: recordingMeter.sample,
      onTranscriptPartial: (text) => {
        if (!text.trim()) return;
        recordingTranscript.current = text;
        setRecording((current) =>
          current ? { ...current, transcript: text } : current
        );
      },
      onTranscriptFinal: (text, reason, audio, failure, recognition) => {
        if (!voice.ownsFinal(audio)) return;
        const retainedText = text.trim() ? text : recordingTranscript.current;
        const audioFailure = finalAudioFailure(reason, failure);
        let wakeReadback = recognition === 'on_device';
        recordingTranscript.current = '';
        setRecording((current) =>
          current && current.phase !== 'discarding'
            ? { ...current, phase: 'saving' }
            : current
        );
        void voice
          .settle(retainedText, audio, audioFailure, recognition ?? null)
          .then((outcome) => {
            if (outcome.kind === 'kept') {
              thoughtLanded();
              if (outcome.audioIncomplete && !outcome.material.audioMissing) {
                setVoiceIssue('The recording stopped before it was complete. The audio saved so far was kept; check it before relying on these words.');
              } else if (outcome.material.audioMissing) {
                setVoiceIssue(outcome.transcriptWriteFailed
                  ? 'Neither the audio nor the words could be saved. Check free storage and try again.'
                  : 'The words were kept, but the original audio could not be saved on this phone.');
              } else if (outcome.transcriptWriteFailed) {
                setVoiceIssue('The original audio was kept, but its words could not be saved. They can be read from the recording later.');
              }
            } else if (outcome.kind === 'nothing') {
              if (audioFailure || audio) {
                setVoiceIssue('The recording could not be kept. Check free storage and try again.');
              } else if (reason === 'manual' || reason === 'no_input') {
                setVoiceIssue('No audio was captured. Try recording again.');
              }
            }
            if (outcome.kind === 'kept' && outcome.readbackQueued) wakeReadback = true;
          })
          .catch(() => setVoiceIssue('The recording could not be finished. Check the Record before trying again.'))
          .finally(() => {
            setRecording(null);
            readbackActivity.current.recording = false;
            if (wakeReadback) transcripts?.wake();
            else transcripts?.resumeAfterInteraction();
          });
      },
      onError: () => {
        recordingTranscript.current = '';
        readbackActivity.current.recording = false;
        setRecording(null);
        setVoiceIssue('The recording stopped unexpectedly. Check the Record before trying again.');
        transcripts?.resumeAfterInteraction();
      },
    });
  }, [services.voiceEngine, voice, transcripts, recordingMeter]);

  /** The elapsed counter only runs while something is being said. */
  useEffect(() => {
    if (recording?.phase !== 'listening') return;
    const id = setInterval(() => {
      setRecording((current) =>
        current?.phase === 'listening'
          ? { ...current, seconds: (Date.now() - recordingStartedAt.current) / 1000 }
          : current
      );
    }, 1000);
    return () => clearInterval(id);
  }, [recording?.phase]);

  const startVoice = useCallback(async () => {
    readbackActivity.current.recording = true;
    recordingTranscript.current = '';
    setVoiceIssue(null);
    recordingMeter.reset();
    setRecording({ phase: 'starting', seconds: 0, transcript: '', meter: recordingMeter });
    try {
      await voice.start();
      return true;
    } catch (error) {
      readbackActivity.current.recording = false;
      setRecording(null);
      setVoiceIssue(error instanceof Error ? error.message : 'The recording could not start.');
      transcripts?.resumeAfterInteraction();
      return false;
    }
  }, [voice, transcripts, recordingMeter]);

  const stopVoice = useCallback(async () => {
    setRecording((current) =>
      current ? { ...current, phase: 'saving' } : current
    );
    voice.stop();
  }, [voice]);

  const cancelVoice = useCallback(async () => {
    setRecording((current) =>
      current ? { ...current, phase: 'discarding' } : current
    );
    voice.cancel();
  }, [voice]);

  /* --------------------------------------------------------------------- share */

  const shareInbox = services.shareInbox;
  useEffect(() => {
    if (!shareInbox) return;
    const intake = createShareIntake(shareInbox, store);
    const run = () => {
      void intake.run().catch(() => { /* The inbox will be read again on foreground. */ });
    };
    const first = setTimeout(() => {
      if (!AppState.currentState || AppState.currentState === 'active') run();
    }, 1200);
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => { clearTimeout(first); foreground.remove(); };
  }, [shareInbox, store]);

  useEffect(() => {
    // Nothing arrived is not something to handle. Saying it was handled is how a share
    // gets marked taken before it is made.
    if (!services.incomingShare || services.incomingShare.length === 0) return;
    closeIntro();
    setQuietPanel(null);
    const intake = readShare(services.incomingShare);
    services.onShareHandled();
    if (!intake) return;

    setShare(intake);
    setShareWords('');

    // "you met this site before" is read from the record, offline, before the surface draws.
    if (intake.url && (!services.privacy || services.privacy.canRead())) {
      void (async () => {
        const met = await surfaceStore.encountersOf(urlKey(intake.url!));
        setShareMetBefore(
          metBeforeLabel(met.map((m) => monthLabel(m.at, Date.now(), true)))
        );
      })().catch(() => setShareMetBefore(''));
    } else {
      setShareMetBefore(!services.privacy || services.privacy.canRead() ? 'first time here' : '');
    }
  }, [closeIntro, services.incomingShare, services.onShareHandled, surfaceStore, services.privacy]);

  const leaveShare = useCallback(async () => {
    if (!share) return;
    const words = shareWords.trim();
    await store.capture({
      body: share.url ? words : (share.text ?? words),
      method: 'shared',
      origin: 'share',
      encounter: share.url
        ? { urlRaw: share.url, sourceApp: 'share', selectedText: share.selectedText, title: share.title }
        : null,
    });
    thoughtLanded();
    setShare(null);
    setShareWords('');
  }, [share, shareWords, store]);

  /* --------------------------------------------------------------- deep links */

  useEffect(() => {
    let current = true;
    let newerURL = false;
    const open = (url: string) => {
      if (capabilities.syncSetup && contactInvitationFromUrl(url)) {
        closeIntro();
        setQuietPanel(null);
        setContactPicker(null);
        setPendingInvitation(url);
        return true;
      }
      if (firstLaunch && capabilities.syncSetup && isSyncDeepLinkUrl(url)) closeIntro();
      const action = parseWidgetDeepLink(url);
      if (!action || (action.type === 'quiet' && !capabilities.homeWidget)) return false;
      closeIntro();
      setQuietPanel(action.type === 'quiet' ? 'capture' : null);
      if (action.type === 'quiet') setQuietRequest((request) => request + 1);
      setSurface({ kind: 'record' });
      setShare(null);
      if (action.type === 'capture' && action.mode === 'default') setCaptureRequest((n) => n + 1);
      setReminderRequest(action.type === 'thought' ? { id: action.thoughtId, source: 'widget' } : null);
      return true;
    };
    // Let an ordinary launch proceed if the system is slow. A recognized link can
    // still take precedence when it arrives.
    const ready = () => { if (current && firstLaunch) setInitialLinkReady(true); };
    const bailout = firstLaunch ? setTimeout(ready, 1000) : undefined;
    void Linking.getInitialURL().then((url) => {
      if (current && !newerURL && url) open(url);
    }).catch(() => {}).finally(() => {
      clearTimeout(bailout);
      ready();
    });
    const sub = Linking.addEventListener('url', ({ url }) => { if (open(url)) newerURL = true; });
    return () => { current = false; clearTimeout(bailout); sub.remove(); };
  }, [capabilities.homeWidget, capabilities.syncSetup, closeIntro, firstLaunch]);

  /* --------------------------------------------------------------------- back */

  /**
   * Android's back gesture puts away whatever is in front, one layer at a time: this app's
   * overlays first, then the record's own. See `back.ts`. With nothing in front it is not
   * consumed, and the system leaves the app as it always does.
   *
   * Read through a ref so the one listener always sees the current state, rather than being
   * re-registered — and so re-ordered — on every change.
   */
  const recordBack = useRef<(() => boolean) | null>(null);
  const onBack = useRef<() => boolean>(() => false);
  onBack.current = () => {
    if (quietOpen) { setQuietPanel(null); return true; }
    const step = appBackStep({
      syncOpen: sync.open,
      share: share !== null,
      surface: surface.kind,
      settingsPage: surface.kind === 'settings' ? surface.page : null,
    });
    switch (step) {
      case 'close-sync':
        sync.setOpen(false);
        sync.cancelConfirm();
        account.leave();
        return true;
      case 'close-share':
        setShare(null);
        return true;
      case 'close-widget':
        setSurface({ kind: 'settings', page: 'root' });
        return true;
      case 'settings-notifications':
        setSurface({ kind: 'settings', page: 'notifications' });
        return true;
      case 'settings-root':
        setSurface({ kind: 'settings', page: 'root' });
        setDeleteArmed(false);
        return true;
      case 'close-settings':
        setSurface({ kind: 'record' });
        return true;
      default:
        return recordBack.current?.() ?? false;
    }
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => onBack.current());
    return () => sub.remove();
  }, []);

  /* --------------------------------------------------------------------- gate */

  const contactsAvailable = readAllowed && sync.state === 'on' && isFirebaseSyncConfigured();
  useEffect(() => { if (!contactsAvailable) closeContacts(); }, [contactsAvailable, closeContacts]);
  const readyForInvitation = readAllowed && services.subscriptionLoaded && !services.update.forced;
  useEffect(() => {
    if (!pendingInvitation || !readyForInvitation || !contactsAvailable) return;
    if (sync.open && (!invitationSignIn.current || account.phase !== 'idle')) return;
    const user = getOrInitAuth().currentUser;
    if (!user || user.isAnonymous) return;
    if (invitationSignIn.current) sync.setOpen(false);
    invitationSignIn.current = false;
    setContactPicker({ uid: user.uid, name: user.displayName ?? '', invitation: pendingInvitation });
    setPendingInvitation(null);
  }, [pendingInvitation, readyForInvitation, contactsAvailable, sync.open, sync.setOpen, account.phase]);

  function openContacts(entry?: SharedEntry) {
    const user = getOrInitAuth().currentUser;
    if (contactsAvailable && user && !user.isAnonymous) {
      setContactPicker({ uid: user.uid, name: user.displayName ?? '', entry });
    }
  }

  if (services.update.forced) {
    return (
      <ForcedUpdate
        version={services.update.availableVersion ?? services.update.version}
        onUpdate={services.openStore}
      />
    );
  }

  const introCoversCapture = introAvailable && (!protection.ready || readAllowed) && !share && !sync.open
    && !services.voiceOnOpen && !services.incomingShare?.length;
  const introLaunchReady = introCoversCapture && initialLinkReady && readAllowed && splashHidden;
  const introVisible = introLaunchReady && introLockupFinished;

  return (
    <View style={{ flex: 1, backgroundColor: SURFACE }}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={quietOpen || introCoversCapture}
        importantForAccessibility={quietOpen || introCoversCapture ? 'no-hide-descendants' : 'auto'}
        pointerEvents={quietOpen || introCoversCapture ? 'none' : 'auto'}>
      <RecordApp
        store={surfaceStore}
        privacy={{ locked: !readAllowed, busy: protection.busy, error: protection.error,
          onUnlock: () => void services.privacy?.request('unlock') }}
        bridge={bridge}
        reminders={reminders}
        returnAlerts={returnAlerts}
        returnAlertsChanged={returnAlertsChanged}
        remindersChanged={remindersChanged}
        reminderRequest={surface.kind === 'record' && !share && !sync.open ? reminderRequest : null}
        onReminderHandled={reminderHandled}
        onReturnToScheduled={() => setSurface({ kind: 'settings', page: 'scheduled' })}
        coldStart={coldStart && fontsReady && !firstLaunch}
        captureReady={protection.ready && splashHidden && !introCoversCapture}
        returnCovered={quietOpen || surface.kind !== 'record' || Boolean(share) || sync.open || introCoversCapture}
        onShareEntry={contactsAvailable ? openContacts : undefined}
        onOpenSettings={() => setSurface({ kind: 'settings', page: 'root' })}
        captureRequest={captureRequest}
        onCaptureInputActivity={markCaptureInput}
        voice={{
          start: startVoice,
          stop: stopVoice,
          cancel: cancelVoice,
          state: recording,
          permission: services.microphonePermission(),
          requestPermission: services.requestVoicePermission,
          openSystemSettings: services.openSystemSettings,
        }}
        voiceIssue={voiceIssue}
        audio={services.audio}
        voiceOnOpen={services.voiceOnOpen && fontsReady}
        onVoiceOnOpenHandled={services.onVoiceOnOpenHandled}
        changedAt={changedAt}
        subscribeToFragments={subscribeToFragments}
        capabilities={capabilities}
        backRef={recordBack}
        sync={{ notice: capabilities.syncSetup ? sync.notice : null, onOpen: openSync }}
        update={{
          soft: services.update.soft && !updateDismissed,
          availableVersion: services.update.availableVersion,
          onUpdate: () => {
            setUpdateDismissed(true);
            services.openStore();
          },
          onLater: () => {
            setUpdateDismissed(true);
            services.onDismissSoftUpdate();
          },
        }}
      />
      </View>

      {quietPanel === 'guide' ? <QuietHomeGuide onClose={() => setQuietPanel(null)} /> : null}
      <Quiet visible={quietPanel === 'capture'} openRequest={quietRequest} capture={(body) => surfaceStore.capture({ body, origin: 'mobile' })}
        onExit={() => setQuietPanel(null)} />

      {pendingInvitation && readyForInvitation && !contactsAvailable && !sync.open ? (
        <ContactInvitationGate state={sync.state} configured={services.syncPorts.configured()}
          onClose={() => { invitationSignIn.current = false; setPendingInvitation(null); }}
          onSignIn={() => { invitationSignIn.current = true; openSync(); }} />
      ) : null}
      {contactPicker && contactsAvailable ? <Contacts key={contactPicker.uid + (contactPicker.invitation ?? '')} {...contactPicker} onClose={closeContacts} /> : null}
      {settingsVisible ? (
        <SettingsSurface
          onOpenContacts={contactsAvailable ? () => openContacts() : undefined}
          page={surface.page}
          onRestored={() => setChangedAt((n) => n + 1)}
          setPage={(page) => setSurface({ kind: 'settings', page })}
          onClose={() => setSurface({ kind: 'record' })}
          onOpenQuietGuide={() => setQuietPanel('guide')}
          onSeeWidget={() => setSurface({ kind: 'widget' })}
          onOpenSync={openSync}
          sync={sync}
          account={account}
          services={services}
          reminders={reminders}
          returnAlerts={returnAlerts}
          onReturnAlertsChanged={() => setReturnAlertsChanged((n) => n + 1)}
          recordStore={surfaceStore}
          onManageReminder={(id) => {
            setReminderRequest({ id, source: 'scheduled' });
            setSurface({ kind: 'record' });
          }}
          capabilities={capabilities}
          protection={protection}
          privacy={services.privacy}
          icon={services.icon}
          setIcon={services.onPickIcon}
          analyticsOn={analyticsOn}
          setAnalyticsOn={toggleAnalytics}
          privacyOpen={privacyOpen}
          setPrivacyOpen={setPrivacyOpen}
          deleteArmed={deleteArmed}
          setDeleteArmed={setDeleteArmed}
          deleteBusy={deleteBusy}
          deleteError={deleteError}
          onDelete={async () => {
            setDeleteError(null);
            setDeleteBusy(true);
            try {
              const what = await services.deleteAccount();
              if (what === 'deleted') {
                setDeleteArmed(false);
                setSurface({ kind: 'record' });
                await sync.refresh();
              }
            } catch (err) {
              setDeleteError(
                err instanceof Error && err.message
                  ? err.message
                  : 'could not delete the account · try again'
              );
            } finally {
              setDeleteBusy(false);
            }
          }}
        />
      ) : null}

      {surface.kind === 'widget' ? (
        <WidgetLive
          store={readAllowed && !protection.enabled ? surfaceStore : null}
          onClose={() => setSurface({ kind: 'settings', page: 'root' })}
          onCapture={() => setSurface({ kind: 'record' })}
        />
      ) : null}

      {sync.open && !quietOpen && readAllowed ? (
        <SyncSheet
          state={account.phase === 'idle' ? sync.state : account.phase}
          offline={sync.offline}
          pending={sync.pending}
          onClose={() => {
            sync.setOpen(false);
            sync.cancelConfirm();
            account.leave();
          }}
          plans={account.rows}
          chosenPlan={account.chosen ?? ''}
          onPickPlan={(id) => account.pickPlan(id as ChinottoPackageKind)}
          planCta={account.cta}
          onContinueWithPlan={() => void account.continueWithPlan()}
          onRestore={() => void account.restore()}
          pendingWarning={sync.pendingError}
          errorMessage={
            account.error ??
            sync.deviceError ??
            (account.plansUnavailable ? 'plans could not be read right now' : null)
          }
          onContinueWithSignIn={(provider) => void account.continueWithSignIn(provider)}
          provider={account.provider}
          connectingLine="signing in…"
          devices={sync.devices}
          deviceNoun={capabilities.deviceNoun}
          deviceListReady={sync.deviceListReady}
          justEnabled={account.justEnabled}
          linkCopyLabel={sync.copied ? 'copied' : 'copy the link'}
          onCopyLink={sync.markCopied}
          confirming={sync.confirming}
          confirmingDeviceName={sync.confirmingDeviceName}
          onAskRemoveDevice={sync.askRemoveDevice}
          onRemoveDevice={() => void sync.removeConfirmedDevice(services.revokeDevice)}
          onAskStop={sync.askStop}
          onStop={() => {
            sync.cancelConfirm();
            void account.stop().then(() => sync.refresh());
          }}
          onCancelConfirm={sync.cancelConfirm}
          conflict={sync.conflict}
          onKeepWording={(which) => void sync.keepWording(which, store.correct)}
          onSettleConflict={() => void sync.settleConflict(store.correct)}
          onSignInAgain={() => void account.continueWithSignIn()}
          errorWhen={sync.errorWhen}
        />
      ) : null}

      {share ? (
        <ShareSurface
          title={share.title}
          domain={share.url ? new URL(share.url).hostname.replace(/^www\./, '') : null}
          selectedText={share.selectedText}
          text={share.text}
          metBefore={shareMetBefore}
          fromLabel={`from ${Platform.OS === 'ios' ? 'another app' : 'elsewhere'} · just now`}
          words={shareWords}
          onChangeWords={setShareWords}
          onLeaveIt={() => void leaveShare()}
          onNotNow={() => setShare(null)}
        />
      ) : null}
      {introCoversCapture && !introVisible ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: SURFACE }]}>
          {introLaunchReady ? <FirstLaunchLockup onFinished={finishIntroLockup} /> : null}
        </View>
      ) : null}
      {introVisible ? <ReturnIntro onClose={openRecordFromIntro} /> : null}
    </View>
  );
}

/** Settings, with everything it needs to say what is true read from the real state. */
function SettingsSurface(props: {
  onOpenContacts?: () => void;
  onRestored: () => void;
  page: SettingsPage;
  setPage: (page: SettingsPage) => void;
  onClose: () => void;
  onOpenQuietGuide: () => void;
  onSeeWidget: () => void;
  onOpenSync: () => void;
  sync: ReturnType<typeof useSyncSurface>;
  account: ReturnType<typeof useSyncAccount>;
  services: Services;
  reminders?: Reminders;
  returnAlerts?: ReturnAlerts;
  onReturnAlertsChanged: () => void;
  recordStore: RecordStore;
  onManageReminder: (id: string) => void;
  capabilities: PlatformCapabilities;
  protection: ReturnType<typeof usePrivacy>;
  privacy?: RecordPrivacy;
  icon: 'dark' | 'light';
  setIcon: (v: 'dark' | 'light') => void;
  analyticsOn: boolean;
  /** Flips the preference in the analytics module itself; the value shown follows it. */
  setAnalyticsOn: () => void;
  privacyOpen: boolean;
  setPrivacyOpen: (v: boolean) => void;
  deleteArmed: boolean;
  setDeleteArmed: (v: boolean) => void;
  deleteBusy: boolean;
  deleteError: string | null;
  onDelete: () => Promise<void>;
}) {
  const permission = props.services.microphonePermission();
  const [audioUsage, setAudioUsage] = useState('measuring on this phone…');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    try {
      const bytes = retainedAudioBytes();
      if (active) setAudioUsage(bytes === null ? 'could not measure on this phone' : `${formatStorage(bytes)} on this phone · measured`);
    } catch {
      if (active) setAudioUsage('could not measure on this phone');
    }
    return () => {
      active = false;
      exportAbort.current?.abort();
    };
  }, [props.services.db]);

  const startExport = () => {
    if (exportAbort.current) return;
    const controller = new AbortController();
    exportAbort.current = controller;
    setExportBusy(true);
    setExportError(null);
    void (async () => {
      if (props.privacy?.snapshot().enabled && !await props.privacy.request('unlock')) return;
      if (controller.signal.aborted) return;
      const epoch = props.privacy?.snapshot().epoch;
      const unsubscribe = props.privacy?.subscribe(() => {
        if (!props.privacy!.canRead() || (props.privacy!.snapshot().enabled && props.privacy!.snapshot().epoch !== epoch)) controller.abort();
      });
      try { await exportLocalRecord(props.services.db, controller.signal); }
      finally { unsubscribe?.(); }
    })()
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setExportError(error instanceof Error ? error.message : 'The export could not be prepared.');
        }
      })
      .finally(() => {
        if (exportAbort.current === controller) exportAbort.current = null;
        setExportBusy(false);
      });
  };
  return (
    <Settings
      onOpenContacts={props.onOpenContacts}
      page={props.page}
      onClose={props.onClose}
      onBack={() => {
        props.setPage(props.page === 'scheduled' ? 'notifications' : 'root');
        props.setDeleteArmed(false);
      }}
      onOpenNotifications={props.reminders ? () => props.setPage('notifications') : undefined}
      notificationContent={props.reminders && (props.page === 'scheduled' ? (
        <ScheduledReminders
          reminders={props.reminders}
          store={props.recordStore}
          readAllowed={props.protection.ready && !props.protection.locked}
          unlockBusy={props.protection.busy}
          onUnlock={() => void props.privacy?.request('unlock')}
          onOpen={props.onManageReminder}
        />
      ) : props.page === 'notifications' ? (
        <NotificationSettings
          reminders={props.reminders}
          returnAlerts={props.returnAlerts}
          onReturnAlertsChanged={props.onReturnAlertsChanged}
          openSystemSettings={props.services.openSystemSettings}
          openScheduled={() => props.setPage('scheduled')}
        />
      ) : null)}
      syncLine={props.sync.state === 'checking' ? 'paused · waiting to verify this phone.'
        : props.sync.state === 'revoked' ? 'off · this phone was removed.'
        : settingsCopy.sync({
        on: props.sync.state === 'on',
        offline: props.sync.offline,
        pending: props.sync.pending,
        error: props.sync.state === 'error',
        deviceListReady: props.sync.deviceListReady,
        otherDevice: props.sync.otherDeviceName,
      })}
      syncVerb={settingsCopy.syncVerb({
        on: props.sync.state === 'on',
        error: props.sync.state === 'error',
      })}
      onOpenSync={props.onOpenSync}
      audioUsage={audioUsage}
      restoreContent={<RestoreArchive db={props.services.db} privacy={props.privacy} onRestored={() => {
        props.onRestored();
        const bytes = retainedAudioBytes();
        setAudioUsage(bytes === null ? 'could not measure on this phone' : `${formatStorage(bytes)} on this phone · measured`);
      }} />}
      protection={props.privacy ? {
        enabled: props.protection.enabled, busy: props.protection.busy, error: props.protection.error,
        onToggle: () => void props.privacy!.request(props.protection.enabled ? 'disable' : 'enable'),
      } : undefined}
      exportBusy={exportBusy}
      exportError={exportError}
      onExport={startExport}
      onCancelExport={() => exportAbort.current?.abort()}
      icon={props.icon}
      onPickIcon={props.setIcon}
      micLine={settingsCopy.microphone(permission, props.capabilities.systemName)}
      micDenied={permission === 'denied'}
      onOpenSystemSettings={props.services.openSystemSettings}
      onOpenQuietGuide={props.onOpenQuietGuide}
      onSeeWidget={props.onSeeWidget}
      analyticsOn={props.analyticsOn}
      onToggleAnalytics={props.setAnalyticsOn}
      privacyOpen={props.privacyOpen}
      onTogglePrivacy={() => props.setPrivacyOpen(!props.privacyOpen)}
      hasAccount={props.sync.state === 'on' || props.sync.state === 'error'}
      cloudSignIns={props.account.linkProvider ? {
        providers: props.account.linkedProviders,
        busy: props.account.busy,
        error: props.account.linkError,
        onLink: (provider) => void props.account.linkProvider?.(provider),
      } : undefined}
      onOpenDelete={() => props.setPage('delete')}
      onOpenManifesto={() => props.setPage('manifesto')}
      version={props.services.update.version}
      updateLine={
        // Without an update check there is nothing to say about updates, so nothing is said.
        !props.capabilities.updateGate
          ? null
          : props.services.update.soft && props.services.update.availableVersion
            ? `${props.services.update.availableVersion} is in the app store`
            : 'up to date'
      }
      deleteArmed={props.deleteArmed}
      deleteBusy={props.deleteBusy}
      deleteError={props.deleteError}
      capabilities={props.capabilities}
      onDeleteStep={() => {
        // Armed first, then done. The second press is the one that deletes, and it runs the
        // existing v1 path — Firestore, then the Firebase user, then the local sync state.
        if (!props.deleteArmed) {
          props.setDeleteArmed(true);
          return;
        }
        void props.onDelete();
      }}
    />
  );
}

/** The widget preview, showing the record's actual last line rather than a placeholder. */
function WidgetLive({
  store,
  onClose,
  onCapture,
}: {
  store: RecordStore | null;
  onClose: () => void;
  onCapture: () => void;
}) {
  const [last, setLast] = useState<Material | null>(null);
  useEffect(() => {
    if (!store) return;
    let active = true;
    void store.loadRecord(1).then(rows => {
      if (active) setLast(rows[0] ?? null);
    }).catch(() => { if (active) setLast(null); });
    return () => { active = false; };
  }, [store]);

  const now = Date.now();
  return (
    <WidgetPreview
      lastLine={store ? (last ? firstLine(last) : 'nothing yet') : null}
      lastWhen={
        last ? (dayLabel(last.at, now) === 'today' ? fmtTime(last.at) : dayLabel(last.at, now)) : ''
      }
      onCapture={onCapture}
      onSpeak={onCapture}
      onClose={onClose}
    />
  );
}
