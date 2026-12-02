import { act, renderHook, waitFor } from '@testing-library/react-native';
import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { createBridge } from '../bridge';
import { migrate } from '../migrate';
import { createRecordStore } from '../store';
import { useRecord } from '../useRecord';

it('keeps the history projection when ordinary typing advances wall time', async () => {
  const db = openTestDb();
  await migrate(db);
  let time = Date.parse('2026-12-02T12:00:00Z');
  const now = () => time;
  const store = createRecordStore(db, { newId: () => 'saved', now });
  await store.capture({ body: 'A previously saved thought' });
  const bridge = createBridge(db);
  const { result, unmount } = renderHook(() => useRecord(store, bridge, now, undefined, true, true));
  try {
    await waitFor(() => expect(result.current.ready).toBe(true));
    const history = result.current.rows;
    expect(history.some((row) => row.kind === 'moment')).toBe(true);

    time += 25;
    act(() => result.current.setCaptureInput('A new draft'));

    expect(result.current.input).toBe('A new draft');
    expect(result.current.rows).toBe(history);
  } finally {
    unmount();
    db.close();
  }
});

it('updates typed and transcribed moments without reloading the library', async () => {
  const db = openTestDb();
  await migrate(db);
  let time = Date.parse('2026-12-02T12:00:00Z');
  const now = () => ++time;
  let seq = 0;
  const listeners = new Set<(id: string) => void>();
  const subscribe = (listener: (id: string) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const store = createRecordStore(db, {
    now, newId: () => `thought-${++seq}`,
    onChanged: (id, scope) => { if (scope === 'fragment') listeners.forEach((listen) => listen(id)); },
  });
  const earlier = await store.capture({ body: 'Earlier thought' });
  const load = jest.spyOn(store, 'loadRecord');
  const bridge = createBridge(db);
  const { result, unmount } = renderHook(() => useRecord(store, bridge, now, undefined, true, true, subscribe));
  try {
    await waitFor(() => expect(result.current.ready).toBe(true));
    const unchanged = result.current.material[0];
    await act(async () => { result.current.setCaptureInput('A new typed thought'); });
    await act(async () => { await result.current.submit(); });
    await waitFor(() => expect(result.current.material[0]?.body).toBe('A new typed thought'));

    await act(async () => {
      const voice = await store.capture({ body: '', voice: { audioPath: 'voice/abc.m4a', durationMs: 2000 } });
      await store.setTranscript(voice.id, { state: 'ok', text: 'Spoken thought' });
    });
    await waitFor(() => expect(result.current.material.map((m) => m.body)).toEqual([
      'Spoken thought', 'A new typed thought', 'Earlier thought',
    ]));
    expect(result.current.material.find((m) => m.id === earlier.id)).toBe(unchanged);
    expect(load).toHaveBeenCalledTimes(1);
  } finally {
    unmount();
    db.close();
  }
});

it('keeps a row update ordered after an in-flight full snapshot', async () => {
  const db = openTestDb();
  await migrate(db);
  const listeners = new Set<(id: string) => void>();
  const subscribe = (listener: (id: string) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const store = createRecordStore(db, {
    newId: () => 'new',
    onChanged: (id) => listeners.forEach((listen) => listen(id)),
  });
  let releaseSnapshot!: () => void;
  const snapshot = new Promise<void>((resolve) => { releaseSnapshot = resolve; });
  const load = jest.spyOn(store, 'loadRecord').mockImplementationOnce(async () => {
    await snapshot;
    return [];
  });
  const bridge = createBridge(db);
  const { result, unmount } = renderHook(() => useRecord(store, bridge, Date.now, undefined, true, true, subscribe));
  try {
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await act(async () => { await store.capture({ body: 'Saved after the snapshot' }); });
    await act(async () => { releaseSnapshot(); });
    await waitFor(() => expect(result.current.material[0]?.body).toBe('Saved after the snapshot'));
    expect(load).toHaveBeenCalledTimes(1);
  } finally {
    releaseSnapshot();
    unmount();
    db.close();
  }
});

it('drops an in-flight row update when reading is locked', async () => {
  const db = openTestDb();
  await migrate(db);
  const store = createRecordStore(db, { newId: () => 'private' });
  const thought = await store.capture({ body: 'Private thought' });
  const bridge = createBridge(db);
  jest.spyOn(store, 'loadRecord').mockResolvedValueOnce([]);
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const read = jest.spyOn(store, 'getFragment').mockImplementationOnce(async () => {
    await blocked;
    return thought;
  });
  const listeners = new Set<(id: string) => void>();
  const subscribe = (listener: (id: string) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const view = renderHook(({ unlocked }: { unlocked: boolean }) =>
    useRecord(store, bridge, Date.now, undefined, unlocked, true, subscribe),
    { initialProps: { unlocked: true } });
  try {
    await waitFor(() => expect(view.result.current.ready).toBe(true));
    await act(async () => { listeners.forEach((listen) => listen(thought.id)); });
    expect(read).toHaveBeenCalledWith(thought.id);
    view.rerender({ unlocked: false });
    await act(async () => { release(); });
    expect(view.result.current.material).toEqual([]);
    view.rerender({ unlocked: true });
    await waitFor(() => expect(view.result.current.material[0]?.id).toBe(thought.id));
  } finally {
    release();
    view.unmount();
    db.close();
  }
});
