import { Platform } from 'react-native';
import type { CompletedVoice } from '../../../record/store';

import { voiceNative } from './voiceNative';

export type VoiceCapturePhase = 'idle' | 'listening';

type VoiceCaptureNativeType = {
  start: (options?: Record<string, unknown>) => Promise<void>;
  stop: () => void;
  discard?: (relativePath: string) => void;
  completedRecordings?: () => Promise<CompletedVoice[]>;
  acknowledgeRecording?: (id: string) => Promise<void>;
  permissionStatus?: () => Promise<unknown>;
  requestPermissions?: () => Promise<unknown>;
  transcribeFile?: (relativePath: string) => Promise<{ status?: unknown; text?: unknown }>;
  localRecognitionStatus?: () => Promise<unknown>;
  /** Present when supported; NativeEventEmitter needs it for `addListener`. */
  addListener?: (eventType: string) => void;
  removeListeners?: (count: number) => void;
};

// The iPhone's bridge module, or Android's `modules/chinotto-voice` — same contract.
const { module: NativeVoiceCapture, emitter } = voiceNative<VoiceCaptureNativeType>();

export const voiceCaptureSupported =
  (Platform.OS === 'ios' || Platform.OS === 'android') && NativeVoiceCapture != null;

export const voiceJournalSupported = Boolean(NativeVoiceCapture?.completedRecordings && NativeVoiceCapture?.acknowledgeRecording);

export type VoiceCapturePermission = 'granted' | 'ask' | 'denied';

function asPermission(value: unknown): VoiceCapturePermission {
  return value === 'granted' || value === 'denied' ? value : 'ask';
}

/** Reads the current answer without raising a system prompt. */
export async function voiceCapturePermissionStatus(): Promise<VoiceCapturePermission> {
  if (!NativeVoiceCapture?.permissionStatus) return 'denied';
  try {
    return asPermission(await NativeVoiceCapture.permissionStatus());
  } catch {
    return 'denied';
  }
}

/**
 * Raises the first-use permission prompt without opening a recording. A granted answer is
 * deliberately only preparation: the next intentional tap or hold starts capture.
 */
export async function requestVoiceCapturePermissions(): Promise<'granted' | 'denied'> {
  if (!NativeVoiceCapture?.requestPermissions) return 'denied';
  try {
    return (await NativeVoiceCapture.requestPermissions()) === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export type VoiceCaptureStartOptions = {
  locale?: string;
  /** GPT-style: listen until manual stop (default). `false` = legacy ~10s burst + silence auto-stop. */
  continuous?: boolean;
  /**
   * Where to retain the recording, relative to the app's Documents directory.
   *
   * The audio is the canonical material and the transcript is derived from it, so the file
   * is opened from the same tap that feeds the recogniser — before transcription can
   * succeed or fail. Omit it and nothing is retained.
   */
  audioFileName?: string;
};

export function startVoiceCapture(options?: VoiceCaptureStartOptions) {
  if (!NativeVoiceCapture) {
    return Promise.reject(new Error('Voice capture is not available on this platform.'));
  }
  return NativeVoiceCapture.start({
    continuous: options?.continuous ?? true,
    ...(options?.locale ? { locale: options.locale } : {}),
    ...(options?.audioFileName ? { audioFileName: options.audioFileName } : {}),
  });
}

export function stopVoiceCapture() {
  NativeVoiceCapture?.stop();
}

export function discardVoiceCapture(relativePath: string) {
  if (NativeVoiceCapture?.discard) NativeVoiceCapture.discard(relativePath);
  else stopVoiceCapture();
}

export async function completedVoiceRecordings(): Promise<CompletedVoice[]> {
  return await NativeVoiceCapture?.completedRecordings?.() ?? [];
}

export async function acknowledgeVoiceRecording(id: string): Promise<void> {
  await NativeVoiceCapture?.acknowledgeRecording?.(id);
}

/**
 * What recognition did for one recording. Recognition only ever runs on this phone, so
 * there is no "server" value to report.
 *
 *   * `on_device`   — recognised locally
 *   * `unavailable` — this phone has no local recogniser for the language right now
 *   * `denied`      — speech recognition is not authorised
 *   * `failed`      — recognised locally until the recogniser failed
 *   * `deferred`    — audio finished before recognition, so words will be read from the file
 */
export type VoiceRecognition = 'on_device' | 'unavailable' | 'denied' | 'failed' | 'deferred';

const RECOGNITIONS: readonly VoiceRecognition[] = ['on_device', 'unavailable', 'denied', 'failed', 'deferred'];

function asRecognition(value: unknown): VoiceRecognition | null {
  return RECOGNITIONS.includes(value as VoiceRecognition) ? (value as VoiceRecognition) : null;
}

/** Whether a retained recording could be read back as words, on this phone, right now. */
export type LocalRecognitionStatus = 'available' | 'unavailable' | 'denied' | 'not_determined';

/** Never prompts. `not_determined` means nobody has held the circle yet. */
export async function localRecognitionStatus(): Promise<LocalRecognitionStatus> {
  if (!NativeVoiceCapture?.localRecognitionStatus) return 'unavailable';
  const value = await NativeVoiceCapture.localRecognitionStatus();
  return value === 'available' || value === 'denied' || value === 'not_determined'
    ? value
    : 'unavailable';
}

export type FileTranscription =
  | { status: 'ok'; text: string }
  | { status: 'no_speech' | 'unavailable' | 'denied' | 'failed' | 'busy' | 'missing' };

/** Reads a retained recording back as words, locally only. Never prompts. */
export async function transcribeVoiceFile(relativePath: string): Promise<FileTranscription> {
  if (!NativeVoiceCapture?.transcribeFile) return { status: 'unavailable' };
  const r = await NativeVoiceCapture.transcribeFile(relativePath);
  if (r?.status === 'ok' && typeof r.text === 'string' && r.text.trim()) {
    return { status: 'ok', text: r.text };
  }
  switch (r?.status) {
    case 'no_speech':
    case 'unavailable':
    case 'denied':
    case 'busy':
    case 'missing':
      return { status: r.status };
    default:
      return { status: 'failed' };
  }
}

/**
 * What the recording turned out to be.
 *
 * Present whenever `audioFileName` was given and at least one buffer reached disk. The
 * transcript arriving empty, or not at all, does not affect this: the audio is the canonical
 * material and is reported on every exit path.
 */
export type RetainedAudio = {
  /** Relative to the app's Documents directory. */
  path: string;
  durationMs: number;
};

export type VoiceCaptureSubscriptionHandlers = {
  onStateChange?: (state: VoiceCapturePhase) => void;
  /** Normalized microphone input, 0...1. */
  onLevel?: (level: number) => void;
  onTranscriptPartial?: (text: string) => void;
  onTranscriptFinal?: (
    text: string,
    reason: string,
    audio: RetainedAudio | null,
    audioFailure?: string,
    recognition?: VoiceRecognition | null
  ) => void;
  onError?: (code: string, message?: string) => void;
};

export function subscribeVoiceCapture(handlers: VoiceCaptureSubscriptionHandlers): () => void {
  if (!emitter) {
    return () => {};
  }

  const subs: { remove(): void }[] = [];

  if (handlers.onStateChange) {
    subs.push(
      emitter.addListener('VoiceCaptureState', (e: { state: unknown }) => {
        const s = e?.state;
        if (s === 'idle' || s === 'listening') {
          handlers.onStateChange?.(s);
        }
      }),
    );
  }

  if (handlers.onLevel) {
    subs.push(
      emitter.addListener('VoiceCaptureLevel', (e: { level?: unknown }) => {
        if (typeof e?.level === 'number' && Number.isFinite(e.level)) {
          handlers.onLevel?.(Math.max(0, Math.min(1, e.level)));
        }
      }),
    );
  }

  if (handlers.onTranscriptPartial) {
    subs.push(
      emitter.addListener('VoiceCapturePartial', (e: { text?: string }) => {
        if (typeof e?.text === 'string') {
          handlers.onTranscriptPartial?.(e.text);
        }
      }),
    );
  }

  if (handlers.onTranscriptFinal) {
    subs.push(
      emitter.addListener(
        'VoiceCaptureFinal',
        (e: {
          text?: string;
          reason?: string;
          audioPath?: string;
          durationMs?: number;
          audioFailure?: string;
          recognition?: string;
        }) => {
          if (typeof e?.text !== 'string' || typeof e?.reason !== 'string') {
            return;
          }
          const audio =
            typeof e.audioPath === 'string' && typeof e.durationMs === 'number'
              ? { path: e.audioPath, durationMs: e.durationMs }
              : null;
          handlers.onTranscriptFinal?.(
            e.text,
            e.reason,
            audio,
            e.audioFailure,
            asRecognition(e.recognition)
          );
        },
      ),
    );
  }

  if (handlers.onError) {
    subs.push(
      emitter.addListener('VoiceCaptureError', (e: { code?: string; message?: string }) => {
        if (typeof e?.code === 'string') {
          handlers.onError?.(e.code, typeof e?.message === 'string' ? e.message : undefined);
        }
      }),
    );
  }

  return () => {
    subs.forEach((s) => s.remove());
  };
}
