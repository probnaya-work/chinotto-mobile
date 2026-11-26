import { createWatchIntake, type WatchRecording } from '../watchIntake';
import type { RecordStore } from '../store';

const recording: WatchRecording = {
  id: '5442818b-0bc1-4301-8393-16b42633f910',
  capturedAtMs: 1_800_000_000_000,
  durationMs: 7_000,
  audioUri: 'file:///inbox/capture.m4a',
};

function rig() {
  const completed = new Set<string>();
  const captured = new Set<string>();
  const inbox = {
    pending: jest.fn(async () => completed.has(recording.id) ? [] : [recording]),
    complete: jest.fn(async (id: string) => { completed.add(id); }),
  };
  const store = {
    getFragment: jest.fn(async (id: string) => (
      captured.has(id) ? { id } as Awaited<ReturnType<RecordStore['capture']>> : null
    )),
    capture: jest.fn(async (input: Parameters<RecordStore['capture']>[0]) => {
      captured.add(input.id!);
      return { id: input.id } as Awaited<ReturnType<RecordStore['capture']>>;
    }),
  };
  const retainAudio = jest.fn(async (_uri: string, _path: string) => undefined);
  return { inbox, store, retainAudio, intake: createWatchIntake({ inbox, store, retainAudio }) };
}

it('saves the original audio before writing a dated voice fragment, then completes the inbox item', async () => {
  const { inbox, store, retainAudio, intake } = rig();
  const path = `chinotto/audio/${recording.id}.m4a`;
  await expect(intake.run()).resolves.toBe(true);
  expect(retainAudio).toHaveBeenCalledWith(recording.audioUri, path);
  expect(store.capture).toHaveBeenCalledWith({
    id: recording.id,
    origin: 'watch',
    method: 'voice',
    at: recording.capturedAtMs,
    body: '',
    voice: { audioPath: path, durationMs: recording.durationMs },
  });
  expect(retainAudio.mock.invocationCallOrder[0]).toBeLessThan(store.capture.mock.invocationCallOrder[0]);
  expect(store.capture.mock.invocationCallOrder[0]).toBeLessThan(inbox.complete.mock.invocationCallOrder[0]);
});

it('retains the inbox item when saving audio or writing the fragment fails', async () => {
  const { inbox, store, retainAudio, intake } = rig();
  retainAudio.mockRejectedValueOnce(new Error('disk full'));
  store.capture.mockRejectedValueOnce(new Error('database locked'));
  await expect(intake.run()).resolves.toBe(false);
  expect(store.capture).not.toHaveBeenCalled();
  await expect(intake.run()).resolves.toBe(false);
  expect(inbox.complete).not.toHaveBeenCalled();
  await expect(intake.run()).resolves.toBe(true);
  expect(inbox.complete).toHaveBeenCalledWith(recording.id);
});

it('does not copy audio or create a duplicate when a completed database write is redelivered', async () => {
  const { inbox, store, retainAudio, intake } = rig();
  inbox.complete.mockRejectedValueOnce(new Error('receipt write failed'));
  await expect(intake.run()).resolves.toBe(true);
  await expect(intake.run()).resolves.toBe(false);
  expect(retainAudio).toHaveBeenCalledTimes(1);
  expect(store.capture).toHaveBeenCalledTimes(1);
  expect(inbox.complete).toHaveBeenCalledTimes(2);
});

it('coalesces simultaneous launch and arrival drains', async () => {
  const { store, intake } = rig();
  const first = intake.run();
  const second = intake.run();
  expect(second).toBe(first);
  await first;
  expect(store.capture).toHaveBeenCalledTimes(1);
});

it('imports later thoughts when one recording cannot be retained', async () => {
  const { inbox, store, retainAudio, intake } = rig();
  const later = { ...recording, id: '608bdc43-fab7-4d80-99d7-9d4a792cfb30' };
  inbox.pending.mockResolvedValueOnce([recording, later]);
  retainAudio.mockRejectedValueOnce(new Error('cannot read first recording'));

  await expect(intake.run()).resolves.toBe(true);
  expect(store.capture).toHaveBeenCalledTimes(1);
  expect(store.capture).toHaveBeenCalledWith(expect.objectContaining({ id: later.id }));
  expect(inbox.complete).toHaveBeenCalledWith(later.id);
  expect(inbox.complete).not.toHaveBeenCalledWith(recording.id);
});

it('drains an arrival that occurs while an earlier recording is being retained', async () => {
  const { inbox, store, retainAudio, intake } = rig();
  const later = { ...recording, id: '608bdc43-fab7-4d80-99d7-9d4a792cfb30' };
  let release!: () => void;
  const retaining = new Promise<void>((resolve) => { release = resolve; });
  let began!: () => void;
  const started = new Promise<void>((resolve) => { began = resolve; });
  retainAudio.mockImplementationOnce(async () => { began(); await retaining; });
  inbox.pending.mockResolvedValueOnce([recording]).mockResolvedValueOnce([later]);

  const first = intake.run();
  await started;
  expect(intake.run()).toBe(first);
  release();
  await expect(first).resolves.toBe(true);
  expect(store.capture.mock.calls.map(([input]) => input.id)).toEqual([recording.id, later.id]);
  expect(inbox.complete).toHaveBeenCalledTimes(2);
});

it('can retry after the native inbox cannot be read', async () => {
  const { inbox, store, intake } = rig();
  inbox.pending.mockRejectedValueOnce(new Error('device protected'));
  await expect(intake.run()).rejects.toThrow('device protected');
  await expect(intake.run()).resolves.toBe(true);
  expect(store.capture).toHaveBeenCalledTimes(1);
});
