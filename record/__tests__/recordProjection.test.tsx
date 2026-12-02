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
