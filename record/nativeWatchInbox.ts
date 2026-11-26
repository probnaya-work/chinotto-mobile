import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { ensureAudioDirectory, recordFileSize } from './files';
import type { WatchInboxPort } from './watchIntake';

const nativeModule = Platform.OS === 'ios' ? NativeModules.WatchInboxModule as
  (WatchInboxPort & ConstructorParameters<typeof NativeEventEmitter>[0]) | undefined : undefined;

export const nativeWatchInbox = nativeModule ? {
  pending: () => nativeModule.pending(),
  complete: (id: string) => nativeModule.complete(id),
  subscribe(listener: () => void) {
    const subscription = new NativeEventEmitter(nativeModule).addListener('watchCaptureArrived', listener);
    return () => subscription.remove();
  },
} : null;

export async function retainWatchAudio(audioUri: string, relativePath: string): Promise<void> {
  if ((recordFileSize(relativePath) ?? 0) > 0) return;
  if (!ensureAudioDirectory()) throw new Error('Could not prepare space for the recording.');

  const source = new File(audioUri);
  const destination = new File(Paths.document, relativePath);
  const temporaryPath = `chinotto/watch-${randomUUID()}.m4a`;
  const staging = new File(Paths.document, temporaryPath);
  try {
    await source.copy(staging);
    if (!staging.size) throw new Error('The recording is empty.');
    if ((destination.size ?? 0) > 0) return;
    await staging.move(destination, { overwrite: true });
  } finally {
    // File.move mutates its own URI; a fresh reference only addresses the staging path.
    const partial = new File(Paths.document, temporaryPath);
    try { if (partial.exists) partial.delete(); } catch { /* Inbox still owns the original. */ }
  }
}
