import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { Marked } from '../ui/Marked';
import { parts } from '../model/words';
import { migrate } from '../migrate';
import { createRecordStore } from '../store';
import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { entryToShare } from '../../sync/contactSharing';
import { storeReceivedSource } from '../syncStorage';

it('opens a title link and a bare URL without triggering a parent reader action', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  const view = render(<Marked parts={parts('Read [A title](https://one.test/a), then https://two.test/b.')} />);
  expect(view.queryByText('[A title]')).toBeNull();
  fireEvent.press(view.getByRole('link', { name: 'A title' }), { stopPropagation: jest.fn() });
  fireEvent.press(view.getByRole('link', { name: 'https://two.test/b' }), { stopPropagation: jest.fn() });
  expect(open.mock.calls).toEqual([['https://one.test/a'], ['https://two.test/b']]);
  open.mockRestore();
});

it('retains the exact destinations through capture, correction history, reopen and a received copy', async () => {
  const db = openTestDb();
  try {
    await migrate(db);
    const store = createRecordStore(db, { newId: () => 'original' });
    const original = 'For Alexey: [First](https://one.test/a?q=1&b=2)\n[Second](https://two.test/b%28c%29)';
    const thought = await store.capture({ body: original });
    const corrected = original + '\n[Third](https://three.test/c)';
    await store.correct(thought.id, corrected);
    const reopened = await createRecordStore(db).loadRecord();
    expect(reopened.find(row => row.id === thought.id)?.body).toBe(corrected);
    const copy = entryToShare(thought.id, corrected);
    await storeReceivedSource(db, 'received', copy.body, new Date().toISOString(), 'Alex');
    expect((await store.loadRecord()).find(row => row.id === 'received')).toMatchObject({ body: corrected, receivedFrom: 'Alex' });
    expect(await db.getFirstAsync('SELECT body FROM fragment_revisions WHERE fragment_id = ?', thought.id)).toMatchObject({ body: original });
  } finally { db.close(); }
});
