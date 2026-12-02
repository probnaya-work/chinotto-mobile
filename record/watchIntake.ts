import { audioPathFor } from './files';
import type { RecordStore } from './store';

export type WatchRecording = {
  id: string;
  capturedAtMs: number;
  durationMs: number;
  audioUri: string;
};

export type WatchInboxPort = {
  pending(): Promise<WatchRecording[]>;
  complete(id: string): Promise<void>;
};

/** One importer per Record database. Concurrent wakeups share its drain. */
export function createWatchIntake({
  inbox,
  store,
  retainAudio,
}: {
  inbox: WatchInboxPort;
  store: Pick<RecordStore, 'getFragment' | 'capture'>;
  retainAudio: (audioUri: string, relativePath: string) => Promise<void>;
}) {
  let active: Promise<boolean> | undefined;
  let requested = false;

  async function drain(): Promise<boolean> {
    let imported = false;
    do {
      requested = false;
      for (const recording of await inbox.pending()) {
        try {
          const { id, audioUri, capturedAtMs, durationMs } = recording;
          if (!(await store.getFragment(id))) {
            const audioPath = audioPathFor(id);
            await retainAudio(audioUri, audioPath);
            await store.capture({
              id,
              body: '',
              method: 'voice',
              origin: 'watch',
              at: capturedAtMs,
              voice: { audioPath, durationMs },
            });
            imported = true;
          }
          await inbox.complete(id);
        } catch {
          // This recording stays in the inbox. Later captures can still be imported.
        }
      }
    } while (requested);
    return imported;
  }

  return {
    run() {
      requested = true;
      active ??= drain().finally(() => { active = undefined; });
      return active;
    },
  };
}
