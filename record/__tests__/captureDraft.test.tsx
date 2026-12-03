import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { createBridge } from '../bridge';
import { migrate } from '../migrate';
import { createRecordStore } from '../store';
import { useFindInput } from '../useFindInput';
import { useRecord } from '../useRecord';

async function setup() {
  const db = openTestDb();
  await migrate(db);
  let id = 0;
  const store = createRecordStore(db, { newId: () => `thought-${++id}` });
  return { db, store, bridge: createBridge(db) };
}

it('restores saved capture wording while leaving the search query out of storage', async () => {
  const { db, store } = await setup();
  const first = renderHook(() => useFindInput(store));
  const text = '  an unfinished thought\nwith a second line ';
  act(() => { first.result.current.setInput(text); first.result.current.flushDraft(); });
  act(() => { first.result.current.startFind(); first.result.current.setInput('/lookup only'); });
  await waitFor(async () => expect(await store.readCaptureDraft()).toBe(text));
  first.unmount();
  const next = renderHook(() => useFindInput(store));
  try {
    await waitFor(() => expect(next.result.current.input).toBe(text));
    expect(await store.loadRecord()).toEqual([]);
  } finally { next.unmount(); db.close(); }
});

it.each([true, false])('keeps the draft on failure and confirms only a committed capture (unlocked: %s)', async (unlocked) => {
  const { db, store, bridge } = await setup();
  const view = renderHook(() => useRecord(store, bridge, Date.now, undefined, unlocked, true));
  const feedback = jest.mocked(impactAsync);
  feedback.mockClear();
  const submit = () => unlocked ? view.result.current.submit() : view.result.current.submitLocked();
  try {
    if (unlocked) await waitFor(() => expect(view.result.current.ready).toBe(true));
    await db.execAsync("CREATE TEMP TRIGGER fail_capture BEFORE INSERT ON fragments BEGIN SELECT RAISE(ABORT, 'disk write failed'); END;");
    act(() => view.result.current.setCaptureInput('  keep my exact draft  '));
    await act(async () => { await submit(); });
    expect(feedback).not.toHaveBeenCalled();
    expect(view.result.current.captureInput).toBe('  keep my exact draft  ');
    expect(view.result.current.captureError).toBe(true);
    expect(await store.readCaptureDraft()).toBe('  keep my exact draft  ');
    expect(await store.loadRecord()).toEqual([]);

    await db.execAsync('DROP TRIGGER fail_capture');
    await act(async () => { await submit(); });
    expect(feedback).toHaveBeenCalledTimes(1);
    expect(feedback).toHaveBeenCalledWith(ImpactFeedbackStyle.Light);
    expect(view.result.current.captureInput).toBe('');
    expect(await store.readCaptureDraft()).toBe('');
    expect((await store.loadRecord()).map((thought) => thought.body)).toEqual([
      unlocked ? 'keep my exact draft' : '  keep my exact draft  ',
    ]);
  } finally { view.unmount(); db.close(); }
});

it('keeps the next draft when the previous submission finishes', async () => {
  const { db, store, bridge } = await setup();
  const capture = store.capture;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const save = jest.spyOn(store, 'capture').mockImplementationOnce(async (input) => {
    await pending;
    return capture(input);
  });
  const view = renderHook(() => useRecord(store, bridge, Date.now, undefined, true, true));
  try {
    await waitFor(() => expect(view.result.current.ready).toBe(true));
    act(() => view.result.current.setInput('first thought'));
    let saving: Promise<void> = Promise.resolve();
    act(() => { saving = view.result.current.submit(); });
    expect(save).toHaveBeenCalledTimes(1);
    act(() => { view.result.current.setInput('the next draft'); });
    await act(async () => { release(); await saving; });
    expect(view.result.current.input).toBe('the next draft');
    expect((await store.loadRecord()).map((thought) => thought.body)).toEqual(['first thought']);
  } finally { release(); view.unmount(); db.close(); }
});

it('does not restore a saved draft in a locked Record or overwrite text already being entered', async () => {
  const { db, store } = await setup();
  await store.writeCaptureDraft('earlier private words');
  const view = renderHook(({ unlocked }: { unlocked: boolean }) => useFindInput(store, unlocked),
    { initialProps: { unlocked: false } });
  try {
    expect(view.result.current.input).toBe('');
    act(() => view.result.current.setCaptureInput('new words while locked'));
    view.rerender({ unlocked: true });
    await act(async () => { await Promise.resolve(); });
    expect(view.result.current.input).toBe('new words while locked');
  } finally { view.unmount(); db.close(); }
});
