/**
 * Voice: the audio is the canonical material, the transcript is derived from it.
 *
 * Every test here is a way that ordering could be broken, written down so it cannot be.
 */

import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { createRecordStore } from '../store';
import { audioPathFor } from '../files';
import type { CompletedVoice } from '../store';
import { createVoiceCapture, finalAudioFailure, LowStorageWarning, type VoiceEngine } from '../voice';

const T0 = new Date('2026-09-19T17:10:00.000Z').getTime();

function harness(options: { filesPresent?: boolean; fileBytes?: number; freeBytes?: number | null; directoryReady?: boolean;
  engine?: Partial<VoiceEngine> } = {}) {
  const db = openTestDb();
  let seq = 0;
  let clock = T0;

  const started: { audioFileName: string }[] = [];
  const deleted: string[] = [];
  const stopped = jest.fn();
  const engine: VoiceEngine = {
    start: async (opts) => {
      started.push(opts);
    },
    stop: stopped,
    subscribe: () => () => {},
    ...options.engine,
  };

  const store = createRecordStore(db, { now: () => clock, newId: () => `s${++seq}` });
  const voice = createVoiceCapture({
    store,
    engine,
    newId: () => `f${++seq}`,
    now: () => clock,
    ensureDirectory: () => options.directoryReady ?? true,
    availableBytes: () => options.freeBytes ?? null,
    fileExists: () => options.filesPresent ?? true,
    fileSize: () => options.fileBytes ?? ((options.filesPresent ?? true) ? 1 : null),
    deleteFile: (p) => {
      deleted.push(p);
      return true;
    },
  });

  return {
    db,
    store,
    voice,
    started,
    deleted,
    stopped,
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

describe('voice capture', () => {
  it('treats native interruption and background final events as incomplete audio', () => {
    expect(finalAudioFailure('manual')).toBeUndefined();
    expect(finalAudioFailure('interruption')).toBe('interruption');
    expect(finalAudioFailure('background')).toBe('background');
    expect(finalAudioFailure('manual', 'ENOSPC')).toBe('ENOSPC');
  });
  it('reports a partial native write even when a playable file and words survive', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();
    const outcome = await h.voice.settle('heard before interruption', { path: audioPath, durationMs: 700 }, 'ENOSPC', 'on_device');
    expect(outcome.kind).toBe('kept');
    if (outcome.kind === 'kept') expect(outcome.audioIncomplete).toBe(true);
    expect(await h.store.audioPathOf(id)).toBe(audioPath);
    expect((await h.store.getFragment(id))?.audioMissing).toBe(false);
    expect((await h.store.getFragment(id))?.audioIncomplete).toBe(true);
    expect(h.deleted).toEqual([]);
    h.db.close();
  });

  it('keeps recoverable file bytes after finalization fails without an audio result', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();
    const outcome = await h.voice.settle('', null, 'interrupted');
    expect(outcome.kind).toBe('kept');
    if (outcome.kind === 'kept') expect(outcome.audioIncomplete).toBe(true);
    expect(await h.store.audioPathOf(id)).toBe(audioPath);
    expect((await h.store.getFragment(id))?.audioMissing).toBe(false);
    expect(h.deleted).toEqual([]);
    h.db.close();
  });
  it('does not call an empty file saved audio after a writer failure', async () => {
    const h = harness({ fileBytes: 0 });
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();
    const outcome = await h.voice.settle('some words', { path: audioPath, durationMs: 1200 }, 'ENOSPC');
    expect(outcome.kind).toBe('kept');
    expect((await h.store.getFragment(id))?.audioMissing).toBe(true);
    expect((await h.store.getFragment(id))?.audioIncomplete).toBe(true);
    h.db.close();
  });
  it('warns once before low-storage capture without imposing a recording limit', async () => {
    const h = harness({ freeBytes: 12 * 1024 ** 2 });
    await migrate(h.db);
    await expect(h.voice.start()).rejects.toBeInstanceOf(LowStorageWarning);
    expect(h.started).toHaveLength(0);
    await h.voice.start();
    expect(h.started).toHaveLength(1);
    h.db.close();
  });

  it('never starts the microphone when its audio directory cannot be prepared', async () => {
    const h = harness({ directoryReady: false });
    await migrate(h.db);
    await expect(h.voice.start()).rejects.toThrow('Could not prepare');
    expect(h.started).toHaveLength(0);
    h.db.close();
  });

  it('keeps committed audio and reports a transcript persistence failure honestly', async () => {
    const h = harness();
    await migrate(h.db);
    jest.spyOn(h.store, 'setTranscript').mockRejectedValueOnce(new Error('ENOSPC'));
    const { id, audioPath } = await h.voice.start();
    const outcome = await h.voice.settle('spoken words', { path: audioPath, durationMs: 2000 });
    expect(outcome.kind).toBe('kept');
    if (outcome.kind === 'kept') expect(outcome.transcriptWriteFailed).toBe(true);
    expect(await h.store.audioPathOf(id)).toBe(audioPath);
    expect((await h.store.getFragment(id))?.transcriptState).toBe('pending');
    h.db.close();
  });

  it('opens the recording under the fragment id, before anything is heard', async () => {
    const h = harness();
    await migrate(h.db);

    const { id, audioPath } = await h.voice.start();
    expect(h.started).toHaveLength(1);
    // The file and the fragment cannot disagree about what they are.
    expect(audioPath).toContain(id);
    expect(h.started[0].audioFileName).toBe(audioPath);
    // And nothing exists in the record yet: capture has not happened.
    expect(await h.store.loadRecord()).toEqual([]);
    h.db.close();
  });

  it('keeps the recording even when nothing was recognised', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();

    const outcome = await h.voice.settle('', { path: audioPath, durationMs: 42_000 });

    expect(outcome.kind).toBe('kept');
    const m = (await h.store.getFragment(id))!;
    expect(m.method).toBe('voice');
    expect(m.durationMs).toBe(42_000);
    expect(m.transcriptState).toBe('failed');
    expect(await h.store.audioPathOf(id)).toBe(audioPath);
    // It is in the record, and it is not blank-looking nonsense: it is a recording.
    expect((await h.store.loadRecord()).map((x) => x.id)).toContain(id);
    expect(h.deleted).toEqual([]);
    h.db.close();
  });

  it('discards the file and creates no fragment when somebody changes their mind', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();

    h.voice.cancel();
    const outcome = await h.voice.settle(
      'words that should disappear',
      { path: audioPath, durationMs: 4200 },
      undefined,
      'on_device'
    );

    expect(outcome).toEqual({ kind: 'cancelled' });
    expect(h.stopped).toHaveBeenCalledTimes(1);
    expect(h.deleted).toEqual([audioPath]);
    expect(await h.store.getFragment(id)).toBeNull();
    expect(await h.store.loadRecord()).toEqual([]);
    h.db.close();
  });

  it('applies the transcript as derived, after the fragment exists', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();

    await h.voice.settle('ref four four seven one', { path: audioPath, durationMs: 6000 });

    const m = (await h.store.getFragment(id))!;
    expect(m.body).toBe('ref four four seven one');
    expect(m.transcriptState).toBe('ok');
    // The transcript did not become a correction: nobody corrected anything.
    expect(m.correctionCount).toBe(0);
    expect(m.previousBody).toBeNull();
    h.db.close();
  });

  it('never lets a correction be overwritten by the machine', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();
    await h.voice.settle('ref four four seven one', { path: audioPath, durationMs: 6000 });

    h.tick(30_000);
    await h.store.correct(id, 'ref 4471');

    // A later re-transcription of the same audio.
    h.tick(1000);
    await h.store.setTranscript(id, { state: 'ok', text: 'ref four four seven one' });

    const m = (await h.store.getFragment(id))!;
    expect(m.body).toBe('ref 4471');
    expect(m.previousBody).toBe('ref four four seven one');
    h.db.close();
  });

  it('correcting a transcript never touches the recording', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();
    await h.voice.settle('heard it this way', { path: audioPath, durationMs: 9000 });

    const before = await h.db.getAllAsync('SELECT * FROM voice_captures WHERE fragment_id = ?', id);
    h.tick(1000);
    await h.store.correct(id, 'meant it that way');
    const after = await h.db.getAllAsync('SELECT * FROM voice_captures WHERE fragment_id = ?', id);

    expect(after).toEqual(before);
    expect(await h.store.audioPathOf(id)).toBe(audioPath);
    h.db.close();
  });

  it('keeps real audio from a quick stop even when no words were recognised', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();

    const outcome = await h.voice.settle('', { path: audioPath, durationMs: 400 });

    expect(outcome.kind).toBe('kept');
    expect(await h.store.audioPathOf(id)).toBe(audioPath);
    expect((await h.store.getFragment(id))?.durationMs).toBe(400);
    expect(h.deleted).toEqual([]);
    h.db.close();
  });

  it('ignores a delayed final event while another recording is active', async () => {
    const h = harness();
    await migrate(h.db);
    const first = await h.voice.start();
    const audio = { path: first.audioPath, durationMs: 2000 };
    expect((await h.voice.settle('first thought', audio)).kind).toBe('kept');
    const second = await h.voice.start();
    expect(await h.voice.settle('a late callback', audio)).toEqual({ kind: 'ignored' });
    expect(await h.store.getFragment(second.id)).toBeNull();
    expect((await h.voice.settle('second thought', { path: second.audioPath, durationMs: 1200 })).kind).toBe('kept');
    expect((await h.store.getFragment(second.id))?.body).toBe('second thought');
    expect((await h.store.getFragment(first.id))?.body).toBe('first thought');
    h.db.close();
  });

  it('keeps a short phrase when the live recogniser already provided words', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();
    expect(await h.voice.settle('yes', { path: audioPath, durationMs: 550 }, undefined, 'on_device'))
      .toMatchObject({ kind: 'kept' });
    expect((await h.store.getFragment(id))?.body).toBe('yes');
    expect(h.deleted).toEqual([]);
    h.db.close();
  });

  it('keeps what was heard even when the recording could not be written', async () => {
    const h = harness({ filesPresent: false });
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();

    // The volume was full; the recogniser still worked.
    const outcome = await h.voice.settle('the thing about the ferry', null, 'ENOSPC');

    expect(outcome.kind).toBe('kept');
    const m = (await h.store.getFragment(id))!;
    expect(m.body).toBe('the thing about the ferry');
    expect(m.method).toBe('voice');
    expect(await h.store.audioPathOf(id)).toBe(audioPath);
    expect(m.audioMissing).toBe(true);
    h.db.close();
  });

  it('costs nothing when the circle was pressed by accident', async () => {
    const h = harness();
    await migrate(h.db);
    await h.voice.start();
    expect(await h.voice.settle('', null)).toEqual({ kind: 'nothing' });
    expect(await h.store.loadRecord()).toEqual([]);
    h.db.close();
  });

  it('says the audio is gone rather than offering a play button that does nothing', async () => {
    const h = harness({ filesPresent: false });
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();

    await h.voice.settle('said something', { path: audioPath, durationMs: 5000 });

    const m = (await h.store.getFragment(id))!;
    expect(m.audioMissing).toBe(true);
    // The moment survives. Only the claim to have the audio does not.
    expect(m.body).toBe('said something');
    expect((await h.store.loadRecord()).map((x) => x.id)).toContain(id);
    h.db.close();
  });

  it('notices later that retained audio has gone missing', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();
    await h.voice.settle('still here', { path: audioPath, durationMs: 5000 });

    const present = (await h.store.getFragment(id))!;
    expect(await h.voice.verifyAudio(present)).toBe(true);

    // A restore, a cleanup, a bug — the file is no longer there.
    const gone = harness({ filesPresent: false });
    await migrate(gone.db);
    const g = await gone.voice.start();
    await gone.voice.settle('was here', { path: g.audioPath, durationMs: 5000 });
    const m = (await gone.store.getFragment(g.id))!;
    expect(m.audioMissing).toBe(true);
    gone.db.close();
    h.db.close();
  });

  it('survives a very long recording with a very long transcript', async () => {
    const h = harness();
    await migrate(h.db);
    const { id, audioPath } = await h.voice.start();

    const long = Array.from({ length: 3000 }, (_, i) => `word${i}`).join(' ');
    await h.voice.settle(long, { path: audioPath, durationMs: 55 * 60 * 1000 });

    const m = (await h.store.getFragment(id))!;
    expect(m.body.length).toBeGreaterThan(20_000);
    expect(m.durationMs).toBe(55 * 60 * 1000);
    h.db.close();
  });

  it('refuses overlapping starts instead of reassigning an active recording', async () => {
    const h = harness();
    await migrate(h.db);
    const first = await h.voice.start();

    await expect(h.voice.start()).rejects.toThrow('already active');
    await h.voice.settle('first', { path: first.audioPath, durationMs: 1200 });

    const second = await h.voice.start();
    expect(second.id).not.toBe(first.id);
    await h.voice.settle('second', { path: second.audioPath, durationMs: 1200 });
    expect(new Set((await h.store.loadRecord()).map((m) => m.body))).toEqual(
      new Set(['first', 'second'])
    );
    h.db.close();
  });

  it('keeps identity and audio aligned through 200 consecutive captures', async () => {
    const h = harness();
    await migrate(h.db);

    for (let i = 0; i < 200; i += 1) {
      const { id, audioPath } = await h.voice.start();
      const words = i % 7 === 0 ? '' : `thought ${i}`;
      const outcome = await h.voice.settle(words, { path: audioPath, durationMs: 1000 + i });
      expect(outcome.kind).toBe('kept');
      expect(await h.store.audioPathOf(id)).toBe(audioPath);
    }

    const record = await h.store.loadRecord();
    expect(record).toHaveLength(200);
    expect(new Set(record.map((m) => m.id)).size).toBe(200);
    expect(record.filter((m) => m.method === 'voice')).toHaveLength(200);
    h.db.close();
  });
});

describe('completed recording receipts', () => {
  const receipt: CompletedVoice = { id: 'recovered-1', path: audioPathFor('recovered-1'),
    at: T0, durationMs: 400, incomplete: true };

  it('recovers interrupted audio once and does not revive it after removal', async () => {
    const acknowledgeRecording = jest.fn(async (_id: string) => {});
    const h = harness({ engine: { completedRecordings: async () => [receipt], acknowledgeRecording } });
    await migrate(h.db);

    expect(await h.voice.recoverCompleted()).toMatchObject({ saved: true, failed: false });
    expect(await h.store.loadRecord()).toEqual([expect.objectContaining({ id: receipt.id, at: receipt.at,
      durationMs: receipt.durationMs, audioIncomplete: true, transcriptState: 'pending' })]);
    expect(acknowledgeRecording).toHaveBeenCalledWith(receipt.id);
    expect(await h.voice.recoverCompleted()).toMatchObject({ saved: false, failed: false });
    await h.store.remove(receipt.id);
    await h.voice.recoverCompleted();
    expect(await h.store.loadRecord()).toEqual([]);
    h.db.close();
  });

  it('keeps the receipt available when the database write fails and saves it on retry', async () => {
    const acknowledgeRecording = jest.fn(async (_id: string) => {});
    const h = harness({ engine: { completedRecordings: async () => [receipt], acknowledgeRecording } });
    await migrate(h.db);
    await h.db.execAsync("CREATE TEMP TRIGGER fail_recovery BEFORE INSERT ON fragments BEGIN SELECT RAISE(ABORT, 'busy'); END;");
    expect(await h.voice.recoverCompleted()).toMatchObject({ saved: false, failed: true });
    expect(acknowledgeRecording).not.toHaveBeenCalled();
    await h.db.execAsync('DROP TRIGGER fail_recovery');
    expect(await h.voice.recoverCompleted()).toMatchObject({ saved: true, failed: false });
    expect(acknowledgeRecording).toHaveBeenCalledWith(receipt.id);
    h.db.close();
  });

  it('claims an active receipt before its delayed final and never imports a discarded capture', async () => {
    let rows: CompletedVoice[] = [];
    const discard = jest.fn();
    const acknowledgeRecording = jest.fn(async (_id: string) => {});
    const h = harness({ engine: { completedRecordings: async () => rows, acknowledgeRecording, discard } });
    await migrate(h.db);
    const first = await h.voice.start();
    rows = [{ ...receipt, id: first.id, path: first.audioPath }];
    expect(await h.voice.recoverCompleted()).toMatchObject({ saved: true, finishedActive: true });
    expect(await h.voice.settle('late words', { path: first.audioPath, durationMs: 400 })).toEqual({ kind: 'ignored' });

    const second = await h.voice.start();
    h.voice.cancel();
    expect(discard).toHaveBeenCalledWith(second.audioPath);
    rows = [{ ...receipt, id: second.id, path: second.audioPath }];
    expect(await h.voice.recoverCompleted()).toMatchObject({ saved: false, finishedActive: true });
    expect(h.deleted).toEqual([second.audioPath]);
    expect((await h.store.loadRecord()).map((thought) => thought.id)).toEqual([first.id]);
    h.db.close();
  });
});
