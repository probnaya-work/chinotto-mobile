import { readShareDelivery, type ShareDelivery } from './share';
import type { RecordStore } from './store';

export type ShareInboxPort = {
  pending(): Promise<ShareDelivery[]>;
  complete(id: string): Promise<void>;
};

/** Multiple foreground events can arrive while a delivery is being committed. */
export function createShareIntake(inbox: ShareInboxPort, store: Pick<RecordStore, 'captureShare'>) {
  let running: Promise<void> | undefined;
  let requested = false;

  async function drain() {
    do {
      requested = false;
      const deliveries = await inbox.pending();
      deliveries.sort((a, b) => a.capturedAtMs - b.capturedAtMs);
      for (const delivery of deliveries) {
        try {
          const share = readShareDelivery(delivery);
          if (share) {
            await store.captureShare({
              id: delivery.id,
              at: delivery.capturedAtMs,
              body: share.url ? delivery.note ?? '' : share.text ?? '',
              method: 'shared',
              origin: 'share',
              encounter: share.url ? {
                urlRaw: share.url,
                sourceApp: 'share',
                selectedText: share.selectedText,
                title: share.title,
              } : null,
            });
          }
          await inbox.complete(delivery.id);
        } catch {
          // Keep this delivery for the next foreground and let other shares through.
        }
      }
    } while (requested);
  }

  return {
    run() {
      requested = true;
      running ??= drain().finally(() => { running = undefined; });
      return running;
    },
  };
}
