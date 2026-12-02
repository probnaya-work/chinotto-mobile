import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { readShareDelivery, type ShareDelivery } from '../share';
import { createShareIntake } from '../shareIntake';
import { createRecordStore } from '../store';

const first: ShareDelivery = {
  id: '84c9d3dc-c0e5-4db4-b9ff-f3ac745702ff',
  capturedAtMs: Date.UTC(2026, 11, 2, 13, 30),
  texts: ['Keep this.', 'A second excerpt.\n\nOriginal line breaks.', 'Keep this.'],
  url: 'https://example.com/conversation/42?ref=share#answer-2',
  title: 'The conversation',
  note: 'use this for the next design review',
};

it('keeps a short selection and the rest of the text with the exact source URL and note', async () => {
  const db = openTestDb();
  try {
    await migrate(db);
    const store = createRecordStore(db);
    const complete = jest.fn(async () => {});
    const intake = createShareIntake({ pending: async () => [first], complete }, store);
    await intake.run();

    expect(await store.getFragment(first.id)).toMatchObject({
      at: first.capturedAtMs,
      method: 'shared',
      origin: 'share',
      body: first.note,
      url: first.url,
      title: first.title,
      selectedText: 'Keep this.\n\nA second excerpt.\n\nOriginal line breaks.',
    });
    expect(complete).toHaveBeenCalledWith(first.id);
  } finally { db.close(); }
});

it('keeps text-only data, including long answers and text that resembles a filename', () => {
  const answer = 'https://example.com is a starting point.\n' + 'Long reply with useful details. '.repeat(350).trim();
  expect(readShareDelivery({ ...first, url: undefined, texts: [answer] })).toEqual({
    url: null, title: null, selectedText: null, text: answer,
  });
  expect(readShareDelivery({ ...first, url: undefined, texts: ['readme.html'] })?.text).toBe('readme.html');
  expect(readShareDelivery({ ...first, texts: ['ok'] })?.selectedText).toBe('ok');
});

it('replays a delivery only once across restarts and keeps a second deliberate share', async () => {
  const db = openTestDb();
  try {
    await migrate(db);
    const store = createRecordStore(db);
    const second = { ...first, id: '192b44fb-aa41-4f3e-bede-9dc82007a4ea', capturedAtMs: first.capturedAtMs + 5000 };
    const complete = jest.fn(async () => {});
    const firstIntake = createShareIntake({ pending: async () => [first], complete }, store);
    await firstIntake.run();
    await store.remove(first.id);

    const afterRestart = createShareIntake({ pending: async () => [second, first], complete }, store);
    await Promise.all([afterRestart.run(), afterRestart.run()]);
    expect((await store.loadRecord()).map((thought) => thought.id)).toEqual([second.id]);
    expect(complete).toHaveBeenCalledWith(first.id);
    expect(complete).toHaveBeenCalledWith(second.id);
  } finally { db.close(); }
});

it('keeps a failed share available for retry while later deliveries commit', async () => {
  const db = openTestDb();
  try {
    await migrate(db);
    const store = createRecordStore(db);
    const second = { id: '192b44fb-aa41-4f3e-bede-9dc82007a4ea', capturedAtMs: first.capturedAtMs + 5000, texts: ['other thought'] };
    const queued = new Map([[first.id, first], [second.id, second]]);
    const complete = jest.fn(async (id: string) => { queued.delete(id); });
    const intake = createShareIntake({ pending: async () => [...queued.values()], complete }, store);
    await db.execAsync(`CREATE TEMP TRIGGER fail_one_share BEFORE INSERT ON encounter_enrichment
      BEGIN SELECT RAISE(ABORT, 'disk write failed'); END;`);
    await intake.run();
    expect(await store.getFragment(first.id)).toBeNull();
    expect(await store.getFragment(second.id)).toMatchObject({ body: 'other thought', url: null });
    expect(complete.mock.calls).toEqual([[second.id]]);

    await db.execAsync('DROP TRIGGER fail_one_share');
    await intake.run();
    expect(await store.getFragment(first.id)).toMatchObject({ title: first.title, url: first.url });
    expect(complete.mock.calls).toEqual([[second.id], [first.id]]);
  } finally { db.close(); }
});
