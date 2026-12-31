/**
 * Chinotto: one surface with an edge at the bottom, and everything else pushed over it.
 *
 * There is no navigation stack and no tab bar, because there is one place. Focus, the years,
 * settings, sync, the share sheet and the forced-update gate are all overlays on the record,
 * and each of them can be left the way it was entered.
 *
 * The order of what is drawn matters and is the prototype's:
 *
 *     status bar (z 3) · pull strip (z 3) · the record · the edge (z 2)
 *     focus / settings (z 4) · years (z 5) · share (z 6) · launch (z 20)
 */

import { useRecordStatusBar, useRecordTheme } from './ui/appearance';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import {
  Animated,
  AppState,
  Platform,
  Pressable,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type TextInputInstance,
} from 'react-native';

import {
  Edge,
  useReducedMotion,
  type EdgeNotice,
  type VoiceCaptureDisplayState,
} from './ui/Edge';
import { dismissKeyboard, useKeyboardInset } from './ui/useKeyboardInset';
import { entryToShare, type SharedEntry } from '../sync/contactSharing';
import { Focus, type QuietScrollPosition } from './ui/Focus';
import { Launch, launchHoldFor } from './ui/Launch';
import { Mark } from './ui/Mark';
import { RecordList } from './ui/RecordList';
import { ReturnBlock } from './ui/ReturnBlock';
import { YearsOverlay } from './ui/YearsOverlay';
import { frame } from './ui/tokens';
import { settingsPullReady } from './feedback';
import { hasFoundSettings, rememberFoundSettings } from './pullHint';
import { type } from './ui/type';
import { useRecord, type SubscribeToFragments } from './useRecord';
import { LockedCapture } from './ui/LockedCapture';
import { RecordOpening } from './ui/record-opening';
import { recordBackStep } from './back';
import { capabilitiesFor, supportsMeaningSearch, type PlatformCapabilities } from './platform';
import { meaningQuery } from './model/find';
import { displayText, firstLine, type Material } from './model/material';
import { dayLabel, fmtTime, fullDate, monthLabel } from './model/time';
import { useSharedMeaningSearch } from './useSharedMeaningSearch';
import type { RecordBridge } from './bridge';
import type { AudioPlaybackPort } from './playback';
import type { RecordStore } from './store';
import { RecordLocked } from './privacy';
import type { Reminders, ThoughtReminder } from './reminders';
import type { ReturnAlerts } from './returnAlerts';
import { reminderDate, reminderTime } from './reminderTime';
import { ReminderSheet, reminderDraft, type ReminderDraft } from './ui/ReminderSheet';
import { ThoughtQuestion } from './ui/ThoughtQuestion';
import { aiHandoffDraft, canAskWithAi, type AiHandoffDraft } from './aiHandoff';

export type ReminderOpenRequest = { id: string; source: 'notification' | 'scheduled' | 'return-alert' | 'widget' };

export type RecordAppProps = {
  store: RecordStore;
  privacy?: { locked: boolean; busy: boolean; error: string | null; onUnlock: () => void };
  bridge: RecordBridge;
  reminders?: Reminders;
  returnAlerts?: ReturnAlerts;
  returnAlertsChanged?: number;
  remindersChanged?: number;
  reminderRequest?: ReminderOpenRequest | null;
  onReminderHandled?: (request: ReminderOpenRequest, consume: boolean) => void;
  onReturnToScheduled?: () => void;
  /** False on a warm resume, so the lockup plays once per cold start and no more. */
  coldStart: boolean;
  returnCovered?: boolean;
  /** The native splash has handed over and the privacy decision is known. */
  captureReady?: boolean;
  onShareEntry?: (entry: SharedEntry) => void;
  sharingUid?: string;
  onOpenSettings: () => void;
  /** Existing capture links focus this edge; Quiet uses its own return destination. */
  captureRequest?: number;
  onCaptureInputActivity?: () => void;
  /** Press-to-record. Release keeps it; slide up locks it; discard leaves no moment behind. */
  voice: {
    start: () => Promise<boolean>;
    stop: () => Promise<void>;
    cancel: () => Promise<void>;
    state: VoiceCaptureDisplayState | null;
    permission: 'granted' | 'ask' | 'denied';
    requestPermission: () => Promise<'granted' | 'denied'>;
    openSystemSettings: () => void;
  };
  voiceIssue?: string | null;
  /** Playing a voice moment back. Absent on a platform that cannot, and then it is not offered. */
  audio?: AudioPlaybackPort;
  /**
   * The widget's `mode=voice`: open listening rather than typing.
   *
   * It goes through the same door the circle does, so it gets the same permission handling
   * — the alternative was a start that failed silently for anybody who had said no.
   */
  voiceOnOpen?: boolean;
  onVoiceOnOpenHandled?: () => void;
  /** Invalidates the whole Record after remote ingest, restore or a structural write. */
  changedAt?: number;
  subscribeToFragments?: SubscribeToFragments;
  sync: {
    notice: { text: string; urgent: boolean } | null;
    onOpen: () => void;
  };
  update: {
    soft: boolean;
    /** The version the store has; null when it is not known. */
    availableVersion: string | null;
    onUpdate: () => void;
    onLater: () => void;
  };
  /** What this phone can do. Defaults to the platform's own answer. */
  capabilities?: PlatformCapabilities;
  /**
   * Where the app's back handler reaches the record's own layers. Set on every render to a
   * function that puts away the top-most one and says whether there was one. See `back.ts`.
   */
  backRef?: React.MutableRefObject<(() => boolean) | null>;
};

export function RecordApp(props: RecordAppProps) {
  const { ink, SURFACE } = useRecordTheme();
  const { fontScale } = useWindowDimensions();
  useRecordStatusBar(props.privacy?.busy ?? false);

  const [active, setActive] = useState(() => !AppState.currentState || AppState.currentState === 'active');
  const captureInProgress = Boolean(props.captureRequest || props.voiceOnOpen || props.voice.state);
  const [showLaunch, setShowLaunch] = useState(props.coldStart);
  const launchVisible = showLaunch && !captureInProgress;
  const returnCovered = Boolean(props.returnCovered || !active || launchVisible || props.voice.state || props.reminderRequest);
  const record = useRecord(props.store, props.bridge, undefined, props.audio, !props.privacy?.locked,
    returnCovered, props.subscribeToFragments);
  const capabilities = props.capabilities ?? capabilitiesFor(Platform.OS);
  const hasSharedThoughts = useMemo(() => record.material.some((thought) => thought.method === 'shared'),
    [record.material]);
  const sharedQuery = record.ready && !returnCovered && !props.privacy?.locked && hasSharedThoughts &&
    record.query && record.findCount === 0 && capabilities.systemName === 'ios' &&
    supportsMeaningSearch(Platform.OS, Platform.Version) ? meaningQuery(record.query) : null;
  const sharedSearch = useSharedMeaningSearch(sharedQuery, record.material);

  const { reminders, returnAlerts, reminderRequest, onReminderHandled } = props;
  const [editor, setEditor] = useState<ReminderDraft | null>(null);
  const [aiDraft, setAiDraft] = useState<AiHandoffDraft | null>(null);
  const [editingFromScheduled, setEditingFromScheduled] = useState(false);
  const [scheduledReminder, setScheduledReminder] = useState<ThoughtReminder | null>(null);
  const [reminderNotice, setReminderNotice] = useState<{ text: string; fragmentId: string | null } | null>(null);
  const [reminderArrival, setReminderArrival] = useState<string | null>(null);
  const focusedId = record.focus?.id;
  const locked = props.privacy?.locked ?? false;
  const { openExisting, clearReturn } = record;
  const aiOpen = !!aiDraft && aiDraft.fragmentId === focusedId;
  const isAuthoring = Boolean(record.editingId || record.continuing || props.voice.state || aiOpen);
  const editorOpen = Boolean(editor && editor.fragmentId === focusedId);
  const quietPosition = useRef<QuietScrollPosition>({ normal: 0, quiet: 0, restore: null });

  const enterQuietReading = (offset: number) => {
    quietPosition.current = { normal: offset, quiet: offset, restore: null };
    if (record.playingId !== null) {
      props.audio?.stop();
      record.setPlayingId(null);
    }
    record.setQuietReading(true);
  };

  const exitQuietReading = () => {
    quietPosition.current.restore = quietPosition.current.normal;
    record.setQuietReading(false);
  };

  useEffect(() => {
    if (!reminders || !focusedId || locked) return;
    let current = true;
    void reminders.get(focusedId).then(
      (reminder) => { if (current) setScheduledReminder(reminder); },
      () => { if (current) setScheduledReminder(null); },
    );
    return () => { current = false; };
  }, [focusedId, locked, reminders, props.remindersChanged]);

  useEffect(() => {
    if (!returnAlerts || locked || !record.ready || !active) return;
    void returnAlerts.reconcile(props.store).catch(() => {});
  }, [returnAlerts, active, locked, record.ready, record.ret, record.retLeaving,
    record.material, record.heldIds, props.store, props.returnAlertsChanged]);

  useEffect(() => {
    if (!reminderRequest || !record.ready || locked || isAuthoring || editorOpen) return;
    let current = true;
    void (async () => {
      try {
        if (reminderRequest.source === 'widget' || reminderRequest.source === 'return-alert') {
          const fromReturn = reminderRequest.source === 'return-alert';
          const returned = fromReturn ? await returnAlerts?.open(reminderRequest.id, props.store, () => current) : null;
          const thought = fromReturn ? returned?.material : await props.store.getFragment(reminderRequest.id);
          if (!current) return;
          if (thought && thought.removedAt === null) {
            openExisting(thought, returned ?? undefined);
            if (returned) clearReturn();
            setReminderArrival(null);
            setReminderNotice(null);
          } else {
            setReminderNotice({
              text: fromReturn ? 'this return is no longer available' : 'this thought is no longer available',
              fragmentId: null,
            });
          }
          onReminderHandled?.(reminderRequest, false);
          return;
        }
        if (!reminders) return;
        const reminder = await reminders.resolve(reminderRequest.id);
        const thought = reminder ? await props.store.getFragment(reminder.fragmentId) : null;
        if (!current) return;
        const fromNotification = reminderRequest.source === 'notification';
        const dueInApp = reminder?.delivery === 'in-app' && reminder.at <= Date.now();
        if (thought && thought.removedAt == null && reminder) {
          openExisting(thought);
          setReminderNotice(null);
          const manage = !fromNotification && !dueInApp;
          setReminderArrival(manage ? null : thought.id);
          if (manage) {
            setScheduledReminder(reminder);
            setEditingFromScheduled(true);
            setEditor(reminderDraft(thought.id, reminder));
          }
        } else {
          setReminderNotice({ text: 'this reminder is no longer available', fragmentId: null });
        }
        onReminderHandled?.(reminderRequest, fromNotification || dueInApp);
      } catch (error) {
        if (current && !(error instanceof RecordLocked)) {
          const text = reminderRequest.source === 'widget' ? 'could not open this thought'
            : reminderRequest.source === 'return-alert' ? 'could not open this return'
              : 'could not open this reminder';
          setReminderNotice({ text, fragmentId: null });
          onReminderHandled?.(reminderRequest, false);
        }
      }
    })();
    return () => { current = false; };
  }, [active, clearReturn, editorOpen, isAuthoring, locked, onReminderHandled, openExisting,
    props.store, record.ready, reminderRequest, reminders, returnAlerts]);


  const closeReminder = () => {
    setEditor(null);
    if (!editingFromScheduled) return;
    setEditingFromScheduled(false);
    record.setFocusId(null);
    props.onReturnToScheduled?.();
  };

  const closeAiHandoff = (replyId: string) => {
    dismissKeyboard();
    setAiDraft((current) => current?.replyId === replyId ? null : current);
  };

  if (props.backRef) {
    props.backRef.current = () => {
      if (locked) return false;
      if (aiDraft && aiOpen) { closeAiHandoff(aiDraft.replyId); return true; }
      if (editorOpen) { closeReminder(); return true; }
      const step = recordBackStep({
        yearsOpen: record.yearsOpen,
        focusOpen: Boolean(record.focus),
        correcting: record.editingId !== null,
        continuing: record.continuing,
        quietReading: record.quietReading,
        anchored: Boolean(record.anchor),
        selected: record.selectedId !== null,
        finding: record.finding,
      });
      switch (step) {
        case 'close-years':
          record.setYearsOpen(false);
          return true;
        case 'cancel-correction':
          record.cancelCorrection();
          return true;
        case 'exit-quiet-reading':
          exitQuietReading();
          return true;
        case 'stop-continue':
          record.stopContinue();
          return true;
        case 'close-focus':
          setReminderArrival(null);
          record.setFocusId(null);
          return true;
        case 'leave-find':
          record.leaveFind();
          return true;
        case 'clear-anchor':
          record.clearAnchor();
          return true;
        case 'clear-selection':
          record.setSelectedId(null);
          return true;
        default:
          return false;
      }
    };
  }
  const reducedMotion = useReducedMotion();
  const keyboardInset = useKeyboardInset();

  /**
   * How tall the edge is right now, so the record can stop short of it.
   *
   * Starts at the design's own figure — the height of an idle edge — and is corrected by
   * the first layout, so nothing moves at launch and nothing is covered afterwards.
   */
  const [edgeHeight, setEdgeHeight] = useState<number>(frame.bottom);
  const [topStripHeight, setTopStripHeight] = useState<number>(frame.pullStripHeight);
  const pullOffset = useRef(new Animated.Value(0)).current;

  /** Shown until the pull has worked once. See `record/pullHint.ts`. */
  const [showPullHint, setShowPullHint] = useState(false);
  useEffect(() => {
    let alive = true;
    void hasFoundSettings().then((found) => {
      if (alive && !found) setShowPullHint(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Reading again is cheap and being wrong is not: a moment that exists and is not drawn
  // reads as a capture that was lost. The first value is skipped — that is the initial load.
  const changedAt = props.changedAt ?? 0;
  useEffect(() => {
    if (changedAt > 0) void record.reload();
    // `record.reload` is stable for a given store; depending on it would reload on nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changedAt]);

  const inputRef = useRef<TextInputInstance>(null);
  useEffect(() => {
    if (!props.captureRequest) return;
    record.clearAnchor();
    record.leaveFind();
    record.setFocusId(null);
    record.setSelectedId(null);
    record.setYearsOpen(false);
    setAiDraft(null);
    // Reset navigation once per explicit capture request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.captureRequest]);

  const focusedRequest = useRef(0);
  const focusedLockedCapture = useRef(false);
  useEffect(() => {
    if (!locked) focusedLockedCapture.current = false;
    if (props.captureReady === false || !active || props.privacy?.busy) return;
    const request = props.captureRequest ?? 0;
    if (props.voiceOnOpen || props.voice.state || props.returnCovered) {
      focusedRequest.current = request;
      focusedLockedCapture.current = locked;
      return;
    }
    if ((!locked && record.anchor) || !inputRef.current) return;
    if (focusedRequest.current === request && (!locked || focusedLockedCapture.current)) return;
    focusedRequest.current = request;
    focusedLockedCapture.current = locked;
    inputRef.current.focus();
  }, [active, locked, props.captureReady, props.captureRequest, props.privacy?.busy, props.returnCovered,
    props.voice.state, props.voiceOnOpen, record.anchor]);

  const [launchLeaving, setLaunchLeaving] = useState(false);
  /** Once per mount, whatever the prop does afterwards. */
  const launchPlayed = useRef(props.coldStart);
  const [micNotice, setMicNotice] = useState<'ask' | 'denied' | null>(null);

  /* ------------------------------------------------------------------- launch */

  const dismissLaunch = useCallback(() => {
    setLaunchLeaving(true);
  }, []);

  // Launch's exit animation must keep the same completion callback across Record updates.
  const finishLaunch = useCallback(() => setShowLaunch(false), []);

  /**
   * The lockup waits for the fonts, so `coldStart` arrives false and turns true a moment
   * later — it is `coldStart && fontsReady`, and the record is drawn before either. Reading
   * it only as initial state meant the lockup never played at all on a real launch: by the
   * time it was true, nothing was looking. It is latched here instead, once per mount.
   */
  useEffect(() => {
    if (captureInProgress) {
      // A widget request can precede font loading, or arrive halfway through the animation.
      launchPlayed.current = true;
      finishLaunch();
      return;
    }
    if (!props.coldStart || launchPlayed.current) return;
    launchPlayed.current = true;
    setShowLaunch(true);
  }, [props.coldStart, captureInProgress, finishLaunch]);

  useEffect(() => {
    if (!launchVisible) return;
    // Count from when the lockup appears. On a production cold start, font loading can take
    // longer than the whole animation; subtracting that time hid the maker line completely.
    const hold = launchHoldFor(reducedMotion);
    const id = setTimeout(dismissLaunch, hold);
    return () => clearTimeout(id);
  }, [launchVisible, reducedMotion, dismissLaunch]);

  /**
   * Any removal whose eight seconds elapsed while the app was closed is published now. This
   * is the other half of the deferral: the window is a promise to the person, not a promise
   * to the process.
   */
  useEffect(() => {
    let alive = true;
    const flush = async () => {
      const due = await props.store.dueRemovals();
      if (alive && due.length) await props.bridge.publishDueRemovals(due);
    };
    void flush();
    const sub = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
      if (state === 'active') void flush();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [props.store, props.bridge]);

  /* -------------------------------------------------------------------- voice */

  /**
   * A second tap may arrive while the phone is still opening the microphone. `stop()` cannot
   * stop a future engine, so the intent is replayed after `start()` settles as well.
   */
  const openingVoice = useRef<Promise<boolean> | null>(null);
  const requestingPermission = useRef<Promise<'granted' | 'denied'> | null>(null);
  const finishAfterOpen = useRef<'keep' | 'discard' | null>(null);

  const startRecording = useCallback(async () => {
    if (openingVoice.current || requestingPermission.current || props.voice.state) return;
    // Speaking is not typing. The keyboard goes away so the recording has the
    // whole edge, which is what the veil and the level meter are drawn against.
    dismissKeyboard();
    if (props.voice.permission === 'denied') {
      setMicNotice('denied');
      // It clears itself. A permission notice that had to be dismissed would be a dialog.
      setTimeout(() => setMicNotice(null), 7000);
      return;
    }
    // A permission prompt is preparation, not a recording. Starting capture behind the
    // system sheet meant its eventual answer inherited the original touch and silently
    // created the first voice moment. The next deliberate tap/hold is the first recording.
    if (props.voice.permission === 'ask') {
      setMicNotice('ask');
      setTimeout(() => setMicNotice(null), 7000);
      const request = props.voice.requestPermission();
      requestingPermission.current = request;
      const permission = await request;
      if (requestingPermission.current === request) requestingPermission.current = null;
      if (permission === 'denied') {
        setMicNotice('denied');
        setTimeout(() => setMicNotice(null), 7000);
      } else {
        setMicNotice(null);
      }
      return;
    }
    setMicNotice(null);
    const opening = props.voice.start();
    openingVoice.current = opening;
    const started = await opening;
    if (openingVoice.current === opening) openingVoice.current = null;
    const finish = finishAfterOpen.current;
    finishAfterOpen.current = null;
    if (started && finish) {
      await (finish === 'discard' ? props.voice.cancel() : props.voice.stop());
    }
  }, [props.voice]);

  const stopRecording = useCallback(async () => {
    if (openingVoice.current) finishAfterOpen.current = 'keep';
    await props.voice.stop();
  }, [props.voice]);

  const cancelRecording = useCallback(async () => {
    // Mark it discarded now, before a fast native final can arrive, then repeat after a
    // pending open so a microphone that was not live yet is also actually stopped.
    if (openingVoice.current) finishAfterOpen.current = 'discard';
    await props.voice.cancel();
  }, [props.voice]);

  /**
   * The widget asked to toggle listening. A second widget tap can reach a foreground app
   * just like a second circle tap, so every entrance to voice keeps the same start/stop
   * promise instead of silently asking an already-running recorder to start again.
   */
  useEffect(() => {
    if (!props.voiceOnOpen) return;
    // A link asking for listening, on a phone that cannot listen, opens the edge for typing.
    if (!capabilities.voice) {
      props.onVoiceOnOpenHandled?.();
      return;
    }
    const id = setTimeout(() => {
      if (props.voice.state) void stopRecording();
      else void startRecording();
      // Acknowledging earlier lets the parent clear voiceOnOpen and cancel this timer
      // before the cold-start request has actually reached the recorder.
      props.onVoiceOnOpenHandled?.();
    }, 320);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.voiceOnOpen]);

  /* ------------------------------------------------------------------ notices */

  const notices: EdgeNotice[] = [];
  if (record.captureError) notices.push({ kind: 'capture', text: 'could not save. your words are still here.' });
  if (micNotice) {
    notices.push({
      kind: 'mic',
      text:
        micNotice === 'denied'
          ? `chinotto can’t hear — the microphone is off for it in ${capabilities.systemName} settings.`
          : `${capabilities.systemName} will ask once whether chinotto may hear you.`,
      // Nothing to offer while the system is the one asking — the notice is saying what is about
      // to happen, not standing in front of it.
      action: micNotice === 'denied' ? 'open settings ›' : undefined,
      onAction:
        micNotice === 'denied'
          ? () => {
              props.voice.openSystemSettings();
              setMicNotice(null);
            }
          : undefined,
    });
  }
  if (reminderNotice && reminderNotice.fragmentId === null) {
    notices.push({ kind: 'reminder', text: reminderNotice.text });
  }
  if (props.voiceIssue) {
    notices.push({ kind: 'mic', text: props.voiceIssue });
  }
  if (record.holdRefused) {
    notices.push({
      kind: 'held',
      text: `already keeping ${record.maxHeld} present · let one go first`,
    });
  }
  if (record.pendingRemoval) {
    notices.push({
      kind: 'undo',
      text: record.undoLabel,
      secondsLeft: record.undoSecondsLeft,
      onUndo: record.bringBack,
    });
  }
  if (props.sync.notice) {
    notices.push({
      kind: 'sync',
      text: props.sync.notice.text,
      urgent: props.sync.notice.urgent,
      onOpen: props.sync.onOpen,
    });
  }
  // No version, no notice: the line names a version, and naming the wrong one is worse
  // than staying quiet.
  if (props.update.soft && props.update.availableVersion) {
    notices.push({
      kind: 'update',
      version: props.update.availableVersion,
      onUpdate: props.update.onUpdate,
      onLater: props.update.onLater,
    });
  }

  /* --------------------------------------------------------------- the record */

  // The capture field belongs to the edge. Once a moment is open, the edge is not the
  // surface in front of anybody any more, so a keyboard raised for it goes too — otherwise
  // it sits over Focus with its caret in a field nobody can see.
  useEffect(() => {
    if (record.focusId) dismissKeyboard();
  }, [record.focusId]);

  const removeMoment = async (moment: Material) => {
    await record.remove(moment);
    void reminders?.reconcile().catch(() => {});
  };

  useEffect(() => {
    if (reminderNotice?.fragmentId !== null) return;
    const timer = setTimeout(() => setReminderNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [reminderNotice]);

  const tapMoment = useCallback(
    (m: Material, tier: number) => {
      // D0 asks once before it acts: the first tap selects and opens the verbs, the second
      // opens the moment. Everything further back opens straight away — there is nothing to
      // act on at a distance.
      if (tier === 0 && record.selectedId !== m.id) {
        record.setSelectedId(m.id);
        return;
      }
      record.setSelectedId(null);
      record.setFocusId(m.id);
    },
    [record]
  );

  if (props.privacy?.locked) return <LockedCapture
    inputRef={inputRef} words={record.captureInput} change={record.setCaptureInput}
    onInputActivity={props.onCaptureInputActivity}
    capture={record.submitLocked}
    captureError={record.captureError}
    onUnlock={props.privacy.onUnlock} busy={props.privacy.busy} error={props.privacy.error}
    onSettings={props.onOpenSettings}
    voice={{ recording: props.voice.state, voice: capabilities.voice,
      onStartRecording: () => void startRecording(), onStopRecording: stopRecording,
      onCancelRecording: cancelRecording }} />;

  return (
    <View
      style={{ flex: 1, backgroundColor: SURFACE }}
      // The launch lockup is not modal, so the first touch anywhere ends it.
      onStartShouldSetResponderCapture={() => {
        if (launchVisible && !launchLeaving) dismissLaunch();
        return false;
      }}
    >
      {/*
        Chinotto's own temporal orientation, and nothing else.

        The prototype draws a clock and a signal/battery glyph here because it is a browser
        mock of a phone. On a phone, iOS owns that row — drawing our own clock put two of
        them on screen at once. So this says only the thing iOS cannot: where in the record
        you are standing, and how to come back.
      */}
      {!record.focus ? (
        <View
          testID="record-top-strip"
          onLayout={(event) => {
            const height = Math.ceil(event.nativeEvent.layout.height);
            if (Number.isFinite(height) && height > 0) setTopStripHeight(height);
          }}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: frame.statusBarHeight,
            flexDirection: fontScale >= 1.3 ? 'column' : 'row',
            minHeight: frame.pullStripHeight,
            zIndex: 3,
          }}
          pointerEvents="box-none"
        >
          <PullStrip
            onOpen={() => {
              setShowPullHint(false);
              void rememberFoundSettings();
              props.onOpenSettings();
            }}
            hint={showPullHint}
            reducedMotion={reducedMotion}
            offset={pullOffset}
          />
          {record.anchor && !record.quietReading ? (
            <View style={{ flexGrow: 1, flexShrink: 1, paddingHorizontal: frame.side, paddingVertical: 7 }}>
              <Text
                onPress={record.clearAnchor}
                accessibilityRole="button"
                style={[type({ size: 12, width: 90, color: ink.meta }), { textAlign: 'right' }]}
              >
                {`▲ today · you are in ${record.anchorLabelFor(record.anchor)}`}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {props.privacy && !record.ready ? (
        <Animated.View style={{ flex: 1, justifyContent: 'center', paddingBottom: keyboardInset }}>
          <RecordOpening reducedMotion={reducedMotion} />
        </Animated.View>
      ) : <RecordList
        accessibilityHidden={record.quietReading || aiOpen}
        keyboardInset={keyboardInset}
        voice={capabilities.voice}
        edgeHeight={edgeHeight}
        topInset={frame.statusBarHeight + topStripHeight}
        pullOffset={pullOffset}
        rows={record.rows}
        now={record.now}
        highlight={record.highlight}
        selectedId={record.selectedId}
        justSavedId={record.justSavedId}
        editSecondsLeft={record.editSecondsLeft}
        continuationOffer={record.offer ? { text: record.offer.text } : null}
        playingId={record.playingId}
        heldIds={record.heldIds}
        lines={record.lines}
        onTapMoment={tapMoment}
        onPlay={(m) => void record.togglePlay(m)}
        onContinue={(m) => {
          record.setSelectedId(null);
          record.setFocusId(m.id);
          record.startContinue();
        }}
        onHold={record.toggleHold}
        onCorrect={record.startCorrect}
        onRemove={removeMoment}
        onAcceptContinuation={record.acceptOffer}
        onRejectContinuation={record.rejectOffer}
        onOpenYears={() => record.setYearsOpen(true)}
        onStandInYear={record.standInYear}
        renderReturn={() =>
          record.ret ? (
            <ReturnBlock
              value={record.ret}
              now={record.now}
              leaving={record.retLeaving}
              reducedMotion={reducedMotion}
              onOpen={record.openReturn}
              onLetGo={() => record.letGo(!reducedMotion)}
            />
          ) : null
        }
        renderFindEmpty={() => (
          <View style={{ gap: 16, marginBottom: 22 }}>
            <Text style={type({ size: 16, width: 90, lineHeight: 1.4, color: ink.far })}>
              {record.guesses.length
                ? 'nothing with those words. shared words, maybe:'
                : 'nothing with those words.'}
            </Text>
            {record.guesses.map((g) => (
              <View key={g.material.id} style={{ flexDirection: 'row', gap: 12 }}>
                <Pressable style={{ flex: 1 }} onPress={() => record.setFocusId(g.material.id)}>
                  <Text
                    style={type({
                      size: 16,
                      width: 88,
                      lineHeight: 1.3,
                      italic: true,
                      color: ink.near,
                    })}
                  >
                    {g.excerpt}
                  </Text>
                  <Text
                    style={[type({ size: 12, width: 90, color: ink.meta }), { marginTop: 2 }]}
                  >
                    {[g.when, g.material.domain, `${g.overlap} shared ${g.overlap === 1 ? 'word' : 'words'}`]
                      .filter(Boolean).join(' · ')}
                  </Text>
                </Pressable>
                <Text
                  onPress={() => record.rejectGuess(g.material)}
                  style={[type({ size: 12, width: 90, color: ink.meta }), { paddingTop: 4 }]}
                >
                  not this
                </Text>
              </View>
            ))}
            {sharedQuery ? (
              sharedSearch.match ? (
                <Pressable
                  accessibilityRole="button"
                  style={{ minHeight: 44, justifyContent: 'center', gap: 4 }}
                  onPress={() => record.setFocusId(sharedSearch.match!.thought.id)}
                >
                  <Text style={type({ size: 16, width: 88, lineHeight: 1.3, italic: true, color: ink.near })}>
                    {sharedSearch.match.excerpt}
                  </Text>
                  <Text style={type({ size: 12, width: 90, color: ink.meta })}>
                    {[fullDate(sharedSearch.match.thought.at), sharedSearch.match.thought.domain, 'possible match by meaning']
                      .filter(Boolean).join(' · ')}
                  </Text>
                </Pressable>
              ) : (
                <View>
                  <Pressable accessibilityRole="button" disabled={sharedSearch.status === 'searching'}
                    style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
                    onPress={() => void sharedSearch.search()}>
                    <Text style={type({ size: 14, width: 94, color: ink.near })}>
                      {sharedSearch.status === 'searching' ? 'looking in shared thoughts…' : 'look in shared thoughts by meaning'}
                    </Text>
                  </Pressable>
                  {sharedSearch.status === 'preparing' || sharedSearch.status === 'unavailable' || sharedSearch.status === 'empty' ? (
                    <Text accessibilityLiveRegion="polite" style={type({ size: 12, width: 90, color: ink.meta })}>
                      {sharedSearch.status === 'preparing'
                        ? 'meaning search is preparing on this device. try again in a moment.'
                        : sharedSearch.status === 'unavailable'
                          ? 'meaning search is unavailable on this device. you can still find exact words.'
                        : 'no clear match in shared thoughts.'}
                    </Text>
                  ) : null}
                </View>
              )
            ) : null}
          </View>
        )}
      />}

      <Edge
        accessibilityHidden={record.quietReading || aiOpen}
        input={record.input}
        onChangeInput={(value) => {
          props.onCaptureInputActivity?.();
          record.setInput(value);
        }}
        onSubmit={record.submit}
        inputRef={inputRef}
        focused={record.inputFocused}
        onFocus={() => {
          launchPlayed.current = true;
          finishLaunch();
          record.setInputFocused(true);
        }}
        onBlur={() => record.setInputFocused(false)}
        onPressCaret={() => inputRef.current?.focus()}
        anchored={Boolean(record.anchor)}
        onClearAnchor={record.clearAnchor}
        findSummary={record.findSummaryText}
        onFind={() => { record.startFind(); inputRef.current?.focus(); }}
        onLeaveFind={() => { record.leaveFind(); inputRef.current?.focus(); }}
        recording={props.voice.state}
        voice={capabilities.voice}
        onStartRecording={() => void startRecording()}
        onStopRecording={stopRecording}
        onCancelRecording={cancelRecording}
        notices={notices}
        keyboardInset={keyboardInset}
        onHeightChange={setEdgeHeight}
      />

      {record.focus && (!props.privacy || record.ready) ? (
        <Focus
          focus={record.focus}
          line={record.line}
          now={record.now}
          unfolded={record.unfolded}
          onUnfold={record.unfold}
          selectedId={record.selectedId}
          onSelect={record.setSelectedId}
          editingId={record.editingId}
          editText={record.editText}
          onChangeEditText={record.setEditText}
          onSaveEdit={record.saveCorrection}
          onCancelEdit={record.cancelCorrection}
          onCorrect={record.startCorrect}
          shownPrevious={record.shownPrevious}
          onTogglePrevious={record.togglePrevious}
          heldIds={record.heldIds}
          onHold={record.toggleHold}
          onRemove={removeMoment}
          fromReminder={record.focus.id === reminderArrival}
          positionAtMoment={record.positionAtMoment}
          returnContext={record.returnContext}
          reducedMotion={reducedMotion}
          quietReading={record.quietReading}
          quietPosition={quietPosition}
          onEnterQuietReading={enterQuietReading}
          onExitQuietReading={exitQuietReading}
          thoughtQuestion={aiDraft && aiOpen ? (
            <ThoughtQuestion
              key={aiDraft.replyId}
              thought={record.focus}
              draft={aiDraft}
              edit={(changes) => setAiDraft((current) => current?.replyId === aiDraft.replyId
                ? { ...current, ...changes } : current)}
              close={() => closeAiHandoff(aiDraft.replyId)}
              saveReply={(body, url) => record.saveAiReply(aiDraft.fragmentId, aiDraft.replyId, body, url)}
            />
          ) : null}
          hasQuestionDraft={aiOpen && !!(aiDraft?.question || aiDraft?.reply)}
          actionSheetOpen={editorOpen}
          sharingUid={props.sharingUid}
          onShare={props.onShareEntry && (record.focus.body.trim() || record.focus.url || record.focus.selectedText) && !editorOpen && !aiOpen && !record.editingId
            ? () => {
              const f = record.focus!;
              props.onShareEntry?.(entryToShare(f.id, f.body, f.selectedText, f.url));
            } : undefined}
          onAskWithAi={!editorOpen && !aiOpen && !record.editingId && canAskWithAi(record.focus) ? () => {
            if (record.focus) setAiDraft(aiHandoffDraft(record.focus, randomUUID()));
          } : undefined}
          reminder={reminders ? {
            scheduled: scheduledReminder?.fragmentId === record.focus.id,
            label: scheduledReminder?.fragmentId === record.focus.id
              ? `reminder · ${reminderDate(scheduledReminder.at)} · ${reminderTime(scheduledReminder.at)}` : 'remind me',
            notice: reminderNotice?.fragmentId === record.focus.id ? reminderNotice.text : null,
            onOpen: () => {
              if (!focusedId) return;
              const id = focusedId;
              setReminderNotice(null);
              void reminders.get(id).then((saved) => setEditor(reminderDraft(id, saved)), () => {
                setReminderNotice({ text: 'could not read this reminder', fragmentId: id });
              });
            },
          } : undefined}
          playingId={record.playingId}
          onPlay={(m) => void record.togglePlay(m)}
          traces={record.focusTraces}
          onOpenTrace={(m) => record.setFocusId(m.id)}
          connections={record.ready && !editorOpen && !aiOpen ? {
            material: record.material,
            rejections: props.store.connectionRejections,
            dismiss: (source, related) => props.store.judgeTrace(source, related, 'connection', 'rejected'),
            onReadRelated: record.openConnection,
          } : undefined}
          continuing={record.continuing}
          continueText={record.continueText}
          continueError={record.continueError}
          onChangeContinueText={record.setContinueText}
          onStartContinue={record.startContinue}
          onSubmitContinue={record.submitContinue}
          onClose={() => {
            if (aiDraft && aiOpen) { closeAiHandoff(aiDraft.replyId); return; }
            record.setFocusId(null);
            setReminderArrival(null);
            record.stopContinue();
            record.cancelCorrection();
          }}
        />
      ) : null}

      {editor && editorOpen && reminders ? (
        <ReminderSheet
          draft={editor}
          change={setEditor}
          reminders={reminders}
          close={closeReminder}
          done={(saved, notice) => {
            setScheduledReminder(saved);
            setReminderNotice(notice ? { text: notice, fragmentId: editor.fragmentId } : null);
            closeReminder();
          }}
          openSettings={props.voice.openSystemSettings}
        />
      ) : null}

      {record.yearsOpen ? (
        <YearsOverlay
          years={record.years}
          onStandInMonth={record.standInMonth}
          onStandInYear={record.standInYear}
          onClose={() => record.setYearsOpen(false)}
        />
      ) : null}

      {launchVisible ? (
        <Launch
          leaving={launchLeaving}
          reducedMotion={reducedMotion}
          onFinished={finishLaunch}
        />
      ) : null}
    </View>
  );
}

/** Tap the mark or pull down and release. Touches elsewhere belong to the Record. */
function PullStrip({
  onOpen,
  hint,
  reducedMotion,
  offset,
}: {
  onOpen: () => void;
  hint: boolean;
  reducedMotion: boolean;
  offset: Animated.Value;
}) {
  const { ink, agency, LIVE } = useRecordTheme();
  const [stage, setStage] = useState<'idle' | 'pulling' | 'ready'>('idle');
  const lastStage = useRef(stage);
  const touch = useRef<{ x: number; y: number; moved: boolean; signalledReady: boolean } | null>(null);

  useEffect(() => () => offset.setValue(0), [offset]);

  function show(next: typeof stage) {
    if (lastStage.current === next) return;
    lastStage.current = next;
    setStage(next);
  }

  function measure({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) {
    if (!touch.current) return 0;
    const dx = Math.abs(pageX - touch.current.x);
    const dy = pageY - touch.current.y;
    if (Math.max(dx, Math.abs(dy)) > frame.pullReveal) touch.current.moved = true;
    return dy > dx ? dy : 0;
  }

  function settle() {
    touch.current = null;
    const lifted = lastStage.current !== 'idle';
    show('idle');
    if (reducedMotion || !lifted) offset.setValue(0);
    else Animated.timing(offset, { toValue: 0, duration: 150, useNativeDriver: false }).start();
  }

  return (
    <View
      style={{
        ...(hint || stage !== 'idle' ? { flexGrow: 1, flexShrink: 1 } : { width: 64 }),
        minHeight: frame.pullStripHeight,
        paddingHorizontal: frame.side,
        paddingVertical: 7,
      }}
      testID="pull-strip"
      accessible
      accessibilityRole="button"
      accessibilityLabel="Settings"
      accessibilityHint="Tap or pull down and release to open Settings"
      accessibilityActions={[{ name: 'activate', label: 'Open Settings' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'activate') onOpen();
      }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, moved: false, signalledReady: false };
        offset.setValue(0);
      }}
      onResponderMove={(e) => {
        const gesture = touch.current;
        if (!gesture) return;
        const distance = measure(e);
        const ready = distance >= frame.pullThreshold;
        offset.setValue(reducedMotion ? 0 : Math.min(32, distance / 3));
        show(ready ? 'ready' : distance > frame.pullReveal ? 'pulling' : 'idle');
        if (ready && !gesture.signalledReady) {
          gesture.signalledReady = true;
          settingsPullReady();
        }
      }}
      onResponderRelease={(e) => {
        const distance = measure(e);
        const open = touch.current && (!touch.current.moved || distance >= frame.pullThreshold);
        settle();
        if (open) onOpen();
      }}
      onResponderTerminate={settle}
    >
      <Animated.View
        testID="pull-strip-content"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 11,
          transform: [{ translateY: offset }],
        }}
        pointerEvents="none"
      >
        <Mark size={stage === 'idle' ? 20 : 24} color={stage === 'idle' ? LIVE : agency.ink} />
        {stage !== 'idle' || hint ? (
          <Text
            style={[type({ size: 14, width: 90, color: ink.meta }), { flexShrink: 1 }]}
          >
            {stage === 'ready' ? 'release for settings' : 'tap or pull for settings'}
          </Text>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** Re-exported for the surfaces that need to say when something was. */
export { dayLabel, monthLabel, displayText };
