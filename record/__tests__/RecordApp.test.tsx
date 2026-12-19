/**
 * The record surface, driven end to end.
 *
 * Renders the real `RecordApp` over a real SQLite database and the real store and bridge —
 * no mocked repository, no fake material. What is asserted is what somebody would see and
 * do: the two-tap rule, capture clearing the field before anything else, the twelve seconds,
 * the eight seconds, standing by typing a date, and Find as a mode of the field.
 */

import React from 'react';
import { AppState, Appearance, Dimensions, Platform, ScrollView, Share, StatusBar, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStringAsync, setStringAsync } from 'expo-clipboard';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { createBridge } from '../bridge';
import { createRecordStore } from '../store';
import { RecordApp } from '../RecordApp';
import { protectRecordStore } from '../privacy';
import { AppearanceProvider } from '../ui/appearance';
import { LAUNCH_HOLD } from '../ui/Launch';
import { motion } from '../ui/tokens';
import { createReminders } from '../reminders';
import { fullDate, MS_DAY } from '../model/time';
import { postponeReminder, reminderPresets, reminderTime } from '../reminderTime';
import { testReminderNotifications } from '../__testsupport__/reminderNotifications';
import { scoreMeaning } from '../nativeConnections';
import { createShareIntake } from '../shareIntake';

jest.mock('../nativeConnections', () => ({ scoreMeaning: jest.fn(async () => null) }));
jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => true),
  getStringAsync: jest.fn(async () => ''),
  isPasteButtonAvailable: true,
  ClipboardPasteButton: (props: object) => require('react').createElement(require('react-native').View, props),
}));

const T0 = new Date('2026-09-19T17:10:00.000Z').getTime();

function harness() {
  const db = openTestDb();
  let seq = 0;
  const tombstoned: string[] = [];

  const bridge = createBridge(db, {
    now: () => Date.now(),
    tombstone: async (_d, id) => {
      tombstoned.push(id);
    },
  });
  const store = createRecordStore(db, { newId: () => `f${++seq}` });

  return { db, store, bridge, tombstoned };
}

const defaults = {
  coldStart: false,
  onOpenSettings: jest.fn(),
  voice: {
    start: jest.fn(async () => true),
    stop: jest.fn(async () => {}),
    cancel: jest.fn(async () => {}),
    state: null,
    permission: 'granted' as const,
    requestPermission: jest.fn(async () => 'granted' as const),
    openSystemSettings: jest.fn(),
  },
  sync: { notice: null, onOpen: jest.fn() },
  update: { soft: false, availableVersion: null, onUpdate: jest.fn(), onLater: jest.fn() },
};

type AppProps = React.ComponentProps<typeof RecordApp>;

async function mount(h: ReturnType<typeof harness>, over: Partial<AppProps> = {}) {
  const view = render(
    <RecordApp store={h.store} bridge={h.bridge} {...defaults} {...over} />
  );
  // The first read resolves before the record says anything about being empty.
  await act(async () => {
    await Promise.resolve();
  });
  return view;
}

describe('the record surface', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    jest.setSystemTime(T0);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens straight into capture, with the record empty and saying so', async () => {
    const h = harness();
    await migrate(h.db);
    await mount(h);

    await waitFor(() =>
      expect(
        screen.getByText('type anything, or hold the circle and talk. slide up to lock it.')
      ).toBeTruthy()
    );
    h.db.close();
  });

  it('clears the field before anything else, and the moment lands', async () => {
    const h = harness();
    await migrate(h.db);
    await mount(h);

    const field = screen.getByLabelText('capture');

    await act(async () => {
      fireEvent.changeText(field, 'dinner friday');
    });
    await act(async () => {
      fireEvent(field, 'submitEditing');
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByText('dinner friday')).toBeTruthy());
    expect(field.props.value).toBe('');

    const rows = await h.store.loadRecord();
    expect(rows.map((r) => r.body)).toEqual(['dinner friday']);
    h.db.close();
  });

  it('keeps the last letter typed before return', async () => {
    const h = harness();
    await migrate(h.db);
    await mount(h);

    const field = screen.getByLabelText('capture');

    // Return is its own native event, arriving straight after the keystroke before it — so
    // both land before the surface has re-rendered. The submit handler used to be a render
    // behind, and dropped that last letter.
    await act(async () => {
      fireEvent.changeText(field, 'ferry back');
      fireEvent(field, 'submitEditing');
      await Promise.resolve();
    });

    await waitFor(async () => {
      const rows = await h.store.loadRecord();
      expect(rows.map((r) => r.body)).toEqual(['ferry back']);
    });
    h.db.close();
  });

  it('keeps line breaks in a correction and commits the latest wording on Save', async () => {
    const h = harness();
    await migrate(h.db);
    const m = await h.store.capture({ body: 'ferry at 18:40' });
    await mount(h);

    await act(async () => {
      fireEvent.press(screen.getByText('ferry at 18:40'));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(screen.getByText('correct'));
      await Promise.resolve();
    });
    const field = screen.getByLabelText('correct the wording');
    expect(field.props.submitBehavior).toBe('newline');
    fireEvent.changeText(field, 'ferry at\n16:40');
    expect(screen.getByLabelText('correct the wording')).toHaveDisplayValue('ferry at\n16:40');
    expect((await h.store.getFragment(m.id))?.body).toBe('ferry at 18:40');

    const save = screen.getByRole('button', { name: 'save' });
    const cancel = screen.getByRole('button', { name: 'cancel' });
    expect(save).toHaveStyle({ minHeight: 48, minWidth: 48 });
    expect(cancel).toHaveStyle({ minHeight: 48, minWidth: 48 });
    await act(async () => {
      fireEvent.changeText(field, 'ferry at\n16:40!');
      fireEvent.press(save);
    });
    await waitFor(async () => {
      expect(await h.store.getFragment(m.id)).toMatchObject({
        body: 'ferry at\n16:40!', previousBody: 'ferry at 18:40', at: m.at,
      });
    });
    h.db.close();
  });

  it('is one line again the moment the words leave it, focus or no focus', async () => {
    const h = harness();
    await migrate(h.db);
    await mount(h);

    const styleOf = () =>
      StyleSheet.flatten(screen.getByLabelText('capture').props.style) as {
        height?: number;
        maxHeight?: number;
      };

    const field = screen.getByLabelText('capture');
    const oneLine = styleOf().height;
    expect(oneLine).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.changeText(field, 'a thought long enough to wrap several times over');
    });

    // With words in it the platform measures the text, and the cap keeps it off the record.
    expect(styleOf().height).toBeUndefined();
    expect(styleOf().maxHeight).toBe(220);

    await act(async () => {
      fireEvent(field, 'submitEditing');
      await Promise.resolve();
    });

    // The field still has focus here, which is exactly where iOS keeps the height it grew
    // to. An eight-line opaque edge over an empty field would cover the moment just taken.
    await waitFor(() => expect(styleOf().height).toBe(oneLine));
    h.db.close();
  });

  it('prepares iOS permissions without turning their answer into a recording', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = {
      ...defaults.voice,
      permission: 'ask' as const,
      requestPermission: jest.fn(async () => 'granted' as const),
      start: jest.fn(async () => true),
    };
    const view = await mount(h, { voice });

    await act(async () => {
      fireEvent.press(screen.getByLabelText('start recording'));
      await Promise.resolve();
    });

    expect(voice.requestPermission).toHaveBeenCalledTimes(1);
    expect(voice.start).not.toHaveBeenCalled();

    // Once prepared, a second deliberate tap is the one that records.
    await act(async () => {
      view.rerender(
        <RecordApp
          store={h.store}
          bridge={h.bridge}
          {...defaults}
          voice={{ ...voice, permission: 'granted' }}
        />
      );
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('start recording'));
      await Promise.resolve();
    });
    expect(voice.start).toHaveBeenCalledTimes(1);
    h.db.close();
  });

  it('uses one circle as a start-stop toggle', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, start: jest.fn(async () => true), stop: jest.fn(async () => {}) };
    const view = await mount(h, { voice });

    // The element the finger goes down on.
    const circle = screen.getByLabelText('start recording');
    await act(async () => {
      fireEvent.press(circle);
      await Promise.resolve();
    });
    expect(voice.start).toHaveBeenCalled();

    // Recording starts, which is also what changes how the circle looks.
    await act(async () => {
      view.rerender(
        <RecordApp
          store={h.store}
          bridge={h.bridge}
          {...defaults}
          voice={{ ...voice, state: { phase: 'listening', seconds: 1, transcript: '' } }}
        />
      );
      await Promise.resolve();
    });

    // The same element, still there. Drawing the speaking state as a different Pressable
    // unmounted the one the finger was on, and the release landed on nothing.
    expect(circle.props.accessibilityLabel).toBe('stop and save recording');
    await act(async () => {
      fireEvent.press(circle);
      await Promise.resolve();
    });
    expect(voice.stop).toHaveBeenCalled();
    h.db.close();
  });

  it('records while held and keeps the recording when the finger is released', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, start: jest.fn(async () => true), stop: jest.fn(async () => {}) };
    await mount(h, { voice });

    const gesture = screen.getByTestId('voice-gesture');
    await act(async () => {
      fireEvent(gesture, 'responderGrant', { nativeEvent: { pageY: 600 } });
      await Promise.resolve();
    });
    expect(voice.start).toHaveBeenCalledTimes(1);

    act(() => jest.advanceTimersByTime(400));
    await act(async () => {
      fireEvent(gesture, 'responderRelease', { nativeEvent: { pageY: 600 } });
      await Promise.resolve();
    });
    expect(voice.stop).toHaveBeenCalledTimes(1);
    h.db.close();
  });

  it('locks a held recording when the finger slides up', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, start: jest.fn(async () => true), stop: jest.fn(async () => {}) };
    const view = await mount(h, { voice });

    const gesture = screen.getByTestId('voice-gesture');
    await act(async () => {
      fireEvent(gesture, 'responderGrant', { nativeEvent: { pageY: 600 } });
      fireEvent(gesture, 'responderMove', { nativeEvent: { pageY: 560 } });
      fireEvent(gesture, 'responderRelease', { nativeEvent: { pageY: 560 } });
      await Promise.resolve();
    });
    expect(voice.start).toHaveBeenCalledTimes(1);
    expect(voice.stop).not.toHaveBeenCalled();

    await act(async () => {
      view.rerender(
        <RecordApp
          store={h.store}
          bridge={h.bridge}
          {...defaults}
          voice={{ ...voice, state: { phase: 'listening', seconds: 1, transcript: '' } }}
        />
      );
      await Promise.resolve();
    });
    expect(screen.getByText('locked · tap the square to keep')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('stop and save recording'));
      await Promise.resolve();
    });
    expect(voice.stop).toHaveBeenCalledTimes(1);
    h.db.close();
  });

  it('locks a fast upward flick even when its move event was coalesced', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, start: jest.fn(async () => true), stop: jest.fn(async () => {}) };
    await mount(h, { voice });

    const gesture = screen.getByTestId('voice-gesture');
    await act(async () => {
      fireEvent(gesture, 'responderGrant', { nativeEvent: { pageY: 600 } });
      fireEvent(gesture, 'responderRelease', { nativeEvent: { pageY: 520 } });
      await Promise.resolve();
    });

    expect(voice.start).toHaveBeenCalledTimes(1);
    expect(voice.stop).not.toHaveBeenCalled();
    h.db.close();
  });

  it('offers a quiet discard action that does not save the recording', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = {
      ...defaults.voice,
      stop: jest.fn(async () => {}),
      cancel: jest.fn(async () => {}),
      state: { phase: 'listening' as const, seconds: 3, transcript: 'not this one' },
    };
    await mount(h, { voice });

    expect(screen.getByText('discard')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('discard recording'));
      await Promise.resolve();
    });

    expect(voice.cancel).toHaveBeenCalledTimes(1);
    expect(voice.stop).not.toHaveBeenCalled();
    h.db.close();
  });

  it('honours a stop tap while the microphone is still opening', async () => {
    const h = harness();
    await migrate(h.db);

    // Starting is not instant: the session, the engine, the file, and the first time round
    // two permission prompts. A quick press is over long before any of it.
    let release: (() => void) | null = null;
    const opening = new Promise<boolean>((resolve) => {
      release = () => resolve(true);
    });
    const voice = {
      ...defaults.voice,
      start: jest.fn(() => opening),
      stop: jest.fn(async () => {}),
    };
    const view = await mount(h, { voice });

    const circle = screen.getByLabelText('start recording');
    await act(async () => {
      fireEvent.press(circle);
      await Promise.resolve();
    });

    await act(async () => {
      view.rerender(
        <RecordApp
          store={h.store}
          bridge={h.bridge}
          {...defaults}
          voice={{ ...voice, state: { phase: 'starting', seconds: 0, transcript: '' } }}
        />
      );
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('stop and save recording'));
      await Promise.resolve();
    });

    // The release has been spent on a recording that had not begun.
    expect(voice.stop).toHaveBeenCalledTimes(1);

    // Now the microphone opens.
    await act(async () => {
      release?.();
      await opening;
      await Promise.resolve();
    });

    // And it is ended again, as if the release had waited — rather than running on until
    // something else was pressed.
    expect(voice.stop).toHaveBeenCalledTimes(2);
    h.db.close();
  });

  it('marks a recording discarded even while the microphone is still opening', async () => {
    const h = harness();
    await migrate(h.db);

    let release: (() => void) | null = null;
    const opening = new Promise<boolean>((resolve) => {
      release = () => resolve(true);
    });
    const voice = {
      ...defaults.voice,
      start: jest.fn(() => opening),
      stop: jest.fn(async () => {}),
      cancel: jest.fn(async () => {}),
    };
    const view = await mount(h, { voice });

    await act(async () => {
      fireEvent.press(screen.getByLabelText('start recording'));
      await Promise.resolve();
      view.rerender(
        <RecordApp
          store={h.store}
          bridge={h.bridge}
          {...defaults}
          voice={{ ...voice, state: { phase: 'starting', seconds: 0, transcript: '' } }}
        />
      );
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('discard recording'));
      await Promise.resolve();
    });

    // The capture is marked discarded before native code can race back with a final file.
    expect(voice.cancel).toHaveBeenCalledTimes(1);
    await act(async () => {
      release?.();
      await opening;
      await Promise.resolve();
    });
    // And the stop is repeated once the microphone really exists.
    expect(voice.cancel).toHaveBeenCalledTimes(2);
    expect(voice.stop).not.toHaveBeenCalled();
    h.db.close();
  });

  it('starts listening for the widget, and does not end it for not being held', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, start: jest.fn(async () => true), stop: jest.fn(async () => {}) };
    const view = await mount(h, { voice });

    await act(async () => {
      view.rerender(
        <RecordApp store={h.store} bridge={h.bridge} {...defaults} voice={voice} voiceOnOpen />
      );
      await Promise.resolve();
    });
    // The effect has to have run before its timer can be advanced.
    await act(async () => {
      jest.advanceTimersByTime(400);
      await Promise.resolve();
    });

    expect(voice.start).toHaveBeenCalled();
    // There is no finger behind a widget recording, so the guard that ends a recording
    // nobody is holding must not apply to it — it ends by pressing the circle.
    expect(voice.stop).not.toHaveBeenCalled();
    h.db.close();
  });

  it('starts a cold voice request before the parent clears its pending flag', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, start: jest.fn(async () => true), stop: jest.fn(async () => {}) };
    const handled = jest.fn();
    function FromWidget() {
      const [pending, setPending] = React.useState(true);
      return <RecordApp store={h.store} bridge={h.bridge} {...defaults} voice={voice}
        voiceOnOpen={pending} onVoiceOnOpenHandled={() => { handled(); setPending(false); }} />;
    }
    render(<FromWidget />);
    await act(async () => { await Promise.resolve(); });
    expect(handled).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(400); await Promise.resolve(); });
    expect(voice.start).toHaveBeenCalledTimes(1);
    expect(handled).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
    expect(voice.start).toHaveBeenCalledTimes(1);
    expect(voice.stop).not.toHaveBeenCalled();
    h.db.close();
  });

  it('cancels a pending widget recording when the surface unmounts', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, start: jest.fn(async () => true) };
    const handled = jest.fn();
    const view = await mount(h, { voice, voiceOnOpen: true, onVoiceOnOpenHandled: handled });
    view.unmount();
    await act(async () => { jest.advanceTimersByTime(400); await Promise.resolve(); });
    expect(voice.start).not.toHaveBeenCalled();
    expect(handled).not.toHaveBeenCalled();
    h.db.close();
  });

  it('keeps the recording on a second voice widget tap', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = {
      ...defaults.voice,
      stop: jest.fn(async () => {}),
      state: { phase: 'listening' as const, seconds: 3, transcript: 'olá' },
    };
    const view = await mount(h, { voice });

    await act(async () => {
      view.rerender(
        <RecordApp store={h.store} bridge={h.bridge} {...defaults} voice={voice} voiceOnOpen />
      );
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(400);
      await Promise.resolve();
    });

    expect(voice.stop).toHaveBeenCalledTimes(1);
    expect(voice.start).not.toHaveBeenCalled();
    h.db.close();
  });

  it('says why nothing happened when the widget asks and the microphone is off', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = {
      ...defaults.voice,
      permission: 'denied' as const,
      start: jest.fn(async () => true),
    };
    const view = await mount(h, { voice });

    await act(async () => {
      view.rerender(
        <RecordApp store={h.store} bridge={h.bridge} {...defaults} voice={voice} voiceOnOpen />
      );
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(400);
      await Promise.resolve();
    });

    // Silence would be the worst answer here: the widget was pressed and nothing happened.
    expect(voice.start).not.toHaveBeenCalled();
    expect(screen.getByText(/open settings/)).toBeTruthy();
    h.db.close();
  });

  it('says how to undo a refusal, and only then offers a way out', async () => {
    const h = harness();
    await migrate(h.db);
    const voice = { ...defaults.voice, permission: 'denied' as const, start: jest.fn(async () => true) };
    await mount(h, { voice });

    await act(async () => {
      fireEvent.press(screen.getByLabelText('start recording'));
      await Promise.resolve();
    });

    // A refusal is the one case where asking again is iOS Settings' job, not the app's.
    expect(voice.start).not.toHaveBeenCalled();
    expect(screen.getByText(/open settings/)).toBeTruthy();
    h.db.close();
  });

  it('shows a moment that something else wrote, without being restarted', async () => {
    const h = harness();
    await migrate(h.db);
    const view = await mount(h);

    // A voice capture settles in `record/voice.ts`; a share lands in the intake. Neither is
    // this surface, and neither used to make it read the record again — the moment existed
    // and went on not being drawn.
    await h.store.capture({
      body: '',
      method: 'voice',
      voice: { audioPath: 'chinotto/audio/f1.m4a', durationMs: 4000 },
    });

    expect(screen.queryByLabelText(/^play /)).toBeNull();

    await act(async () => {
      view.rerender(
        <RecordApp store={h.store} bridge={h.bridge} {...defaults} changedAt={1} />
      );
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByLabelText(/^play /)).toBeTruthy());
    h.db.close();
  });

  it('shows a grounded connection on request and remembers its rejection for the pair', async () => {
    const h = harness();
    await migrate(h.db);
    // Shared vocabulary, no shared phrase — which is what makes it a guess rather than a
    // fact, and therefore something to be asked about.
    await h.store.capture({ body: 'sorting is procrastination with a clear conscience' });
    const mine = await h.store.capture({
      body: 'conscience, procrastination, sorting: three words that never sit together',
    });
    await mount(h);

    await act(async () => {
      fireEvent.press(screen.getByText(/three words that never sit together/));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(screen.getByText(/three words that never sit together/));
      await Promise.resolve();
    });

    expect(screen.queryByText('possible connection')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'look for a connection' })); });
    expect(screen.getByText('possible connection')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^this thought .*three words/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^another thought .*clear conscience/ })).toBeTruthy();
    expect((await h.store.getFragment(mine.id))?.lineId).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('not this'));
      await Promise.resolve();
    });

    // The verdict is canonical: it is written down, and it survives recomputation.
    const judged = await h.db.getAllAsync<{ related_id: string; judgement: string; kind: string }>(
      'SELECT related_id, judgement, kind FROM trace_judgements WHERE fragment_id = ?',
      mine.id
    );
    expect(judged).toEqual([{ related_id: 'f1', judgement: 'rejected', kind: 'connection' }]);
    expect(await h.store.connectionRejections('f1')).toEqual([mine.id]);
    expect(await h.store.connectionRejections('other')).toEqual([]);
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'look for a connection' })); });
    expect(screen.getByText('no clear connection found')).toBeTruthy();
    h.db.close();
  });

  it('opens a dated connection in the existing reader without creating a Line', async () => {
    const h = harness();
    await migrate(h.db);
    const olderAt = T0 - 700 * MS_DAY;
    const other = await h.store.capture({ body: 'sorting is procrastination with a clear conscience', at: olderAt });
    const mine = await h.store.capture({ body: 'conscience, procrastination, sorting: three words together' });
    const view = await mount(h);
    await act(async () => { fireEvent.press(screen.getByText(mine.body)); });
    await act(async () => { fireEvent.press(screen.getByText(mine.body)); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'look for a connection' })); });
    const passage = screen.getByRole('button', { name: /^another thought .*clear conscience/ });
    expect(passage.props.accessibilityLabel).toContain(fullDate(olderAt));
    await act(async () => { fireEvent.press(passage); });
    expect(screen.getByText(`a fragment · ${fullDate(olderAt)}`)).toBeTruthy();
    expect(screen.queryByText('possible connection')).toBeNull();
    expect((await h.store.getFragment(other.id))?.lineId).toBeNull();
    view.unmount();
    h.db.close();
  });

  it.each([18, 26])('shows exact dated originals from meaning search on iOS %s', async (iosVersion) => {
    const h = harness();
    await migrate(h.db);
    const earlier = await h.store.capture({
      body: 'Silence feels harder to sit through than another distraction.', at: T0 - 800 * MS_DAY,
    });
    const recent = await h.store.capture({ body: 'I keep filling every pause with a screen.' });
    jest.mocked(scoreMeaning).mockClear().mockResolvedValueOnce({ scores: [0.94] });
    const platformVersion = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(`${iosVersion}.0`);
    const view = await mount(h);
    try {
      await act(async () => { fireEvent.press(screen.getByText(recent.body)); });
      await act(async () => { fireEvent.press(screen.getByText(recent.body)); });
      expect(scoreMeaning).not.toHaveBeenCalled();
      if (iosVersion >= 26) {
        fireEvent.press(screen.getByRole('button', { name: 'thought actions' }));
      }
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'look for a connection' })); });
      expect(screen.getByText('a possible similarity in meaning · compared on this device')).toBeTruthy();
      const passage = screen.getByRole('button', { name: /another thought .*Silence feels harder/ });
      expect(passage.props.accessibilityLabel).toContain(fullDate(earlier.at));
      await act(async () => { fireEvent.press(passage); });
      expect(screen.getByText(`a fragment · ${fullDate(earlier.at)}`)).toBeTruthy();
    } finally { view.unmount(); platformVersion.mockRestore(); h.db.close(); }
  });

  it('waits for device unlock before opening a thought from its widget link', async () => {
    const h = harness();
    await migrate(h.db);
    const thought = await h.store.capture({ body: 'the exact older thought from the widget', at: T0 - 800 * MS_DAY });
    let unlocked = false;
    const store = protectRecordStore(h.store, () => unlocked);
    const privacy = { locked: true, busy: false, error: null, onUnlock: jest.fn() };
    const onReminderHandled = jest.fn();
    const reminderRequest = { id: thought.id, source: 'widget' as const };
    const props = { store, privacy, reminderRequest, onReminderHandled };
    const view = await mount(h, props);
    try {
      expect(screen.queryByText(thought.body)).toBeNull();
      expect(onReminderHandled).not.toHaveBeenCalled();
      unlocked = true;
      await act(async () => {
        view.rerender(<RecordApp {...defaults} {...props} bridge={h.bridge} privacy={{ ...privacy, locked: false }} />);
      });
      expect(screen.getByText(`a fragment · ${fullDate(thought.at)}`)).toBeTruthy();
      expect(onReminderHandled).toHaveBeenCalledWith(reminderRequest, false);
    } finally { view.unmount(); h.db.close(); }
  });

  it('says the shelf is full rather than doing nothing', async () => {
    const h = harness();
    await migrate(h.db);
    // Five is the limit, and it refuses rather than evicting — there is no ordering on the
    // shelf, so choosing what to drop would be the product choosing for somebody.
    for (let i = 0; i < 5; i += 1) {
      const m = await h.store.capture({ body: `kept ${i}` });
      await h.store.hold(m.id);
    }
    const sixth = await h.store.capture({ body: 'one too many' });
    await mount(h);

    await act(async () => {
      fireEvent.press(screen.getByText('one too many'));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(screen.getByText('hold'));
      await Promise.resolve();
    });

    // The press used to throw into a floating promise and do nothing at all, which reads
    // as a broken button rather than as a full shelf.
    await waitFor(() => expect(screen.getByText(/already keeping 5 present/)).toBeTruthy());
    expect(await h.store.heldIds()).not.toContain(sixth.id);
    h.db.close();
  });

  it('asks once before it acts: the first tap selects, the second opens', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'the folder thing again' });
    await mount(h);

    await waitFor(() => expect(screen.getByText('the folder thing again')).toBeTruthy());

    // Nothing is offered until it is asked for.
    expect(screen.queryByText('correct')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('the folder thing again'));
    });
    expect(screen.getByText('correct')).toBeTruthy();
    expect(screen.getByText('continue')).toBeTruthy();
    expect(screen.getByText('hold')).toBeTruthy();

    // The second tap opens it; focus states what it is and when.
    await act(async () => {
      fireEvent.press(screen.getByText('the folder thing again'));
    });
    await waitFor(() => expect(screen.getByText('‹ Record')).toBeTruthy());
    expect(screen.getByText(/^a fragment · /)).toBeTruthy();
    h.db.close();
  });

  it('keeps a removal to itself for eight seconds, and can be talked out of it', async () => {
    const h = harness();
    await migrate(h.db);
    const m = await h.store.capture({ body: 'a mistake' });
    await h.bridge.mirrorFragment(m.id);
    await mount(h);

    await waitFor(() => expect(screen.getByText('a mistake')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('a mistake'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('remove'));
      await Promise.resolve();
    });

    // Gone from the record, and the offer is standing.
    await waitFor(() => expect(screen.queryByText('a mistake')).toBeNull());
    expect(screen.getByText('bring back')).toBeTruthy();
    expect(h.tombstoned).toEqual([]);

    await act(async () => {
      fireEvent.press(screen.getByText('bring back'));
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByText('a mistake')).toBeTruthy());
    // And nothing was ever told to anyone.
    expect(h.tombstoned).toEqual([]);
    h.db.close();
  });

  it('publishes the removal once the eight seconds are up', async () => {
    const h = harness();
    await migrate(h.db);
    const m = await h.store.capture({ body: 'really gone' });
    await h.bridge.mirrorFragment(m.id);
    await mount(h);

    await waitFor(() => expect(screen.getByText('really gone')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('really gone'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('remove'));
      await Promise.resolve();
    });

    await act(async () => {
      jest.advanceTimersByTime(8000);
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(h.tombstoned).toEqual([m.id]));
    h.db.close();
  });

  it('stands where a typed date says, and comes back', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'old thing', at: new Date(2024, 2, 14).getTime() });
    await h.store.capture({ body: 'new thing' });
    await mount(h);

    const field = screen.getByLabelText('capture');
    // Typing a date means the field is in hand: it has focus when the movement happens.
    await act(async () => {
      fireEvent(field, 'focus');
      fireEvent.changeText(field, 'march 2024');
    });
    await act(async () => {
      fireEvent(field, 'submitEditing');
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByText(/you are in mar 2024/)).toBeTruthy());
    expect(screen.getByText('▲ back to now')).toBeTruthy();
    // The field took the date as a movement, not as material.
    expect((await h.store.loadRecord()).map((r) => r.body)).not.toContain('march 2024');

    await act(async () => {
      fireEvent.press(screen.getByText('▲ back to now'));
    });
    await waitFor(() => expect(screen.queryByText('▲ back to now')).toBeNull());

    // Standing unmounted the field, which therefore never said it lost focus — and the
    // caret is drawn from that flag. The edge used to come back from standing bare.
    expect(screen.getByLabelText('start typing')).toBeTruthy();
    h.db.close();
  });

  it('turns the field into Find and reports literal matches without a cosmetic mode switch', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'the shared folder has three versions' });
    await h.store.capture({ body: 'ferry back is 16:40' });
    await mount(h);

    const field = screen.getByLabelText('capture');
    await act(async () => {
      fireEvent.changeText(field, '/folder');
    });

    await waitFor(() => expect(screen.getByText('1 · in words')).toBeTruthy());
    expect(screen.getByText('the shared folder has three versions')).toBeTruthy();
    expect(screen.queryByText('ferry back is 16:40')).toBeNull();

    expect(screen.queryByLabelText(/change the reading/)).toBeNull();
    expect(screen.queryByText('by meaning')).toBeNull();
    h.db.close();
  });

  it('offers guesses, and takes "not this" for an answer, when the words find nothing', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'filing feels like work and it is not, really' });
    await mount(h);

    const field = screen.getByLabelText('capture');
    await act(async () => {
      fireEvent.changeText(field, '/filing work');
    });

    // "filing work" is not a substring of anything, so the words find nothing.
    await waitFor(() =>
      expect(screen.getByText('nothing with those words. shared words, maybe:')).toBeTruthy()
    );
    expect(screen.getByText('not this')).toBeTruthy();
    expect(screen.getByText(/2 shared words/)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText('not this'));
    });
    await waitFor(() => expect(screen.queryByText('not this')).toBeNull());
    expect(screen.getByText('nothing with those words.')).toBeTruthy();
    h.db.close();
  });

  it('finds the original shared quotation and keeps a failed continuation available to retry', async () => {
    const h = harness();
    await migrate(h.db);
    const quote = {
      id: 'quiet-quote',
      capturedAtMs: T0 - 8 * MS_DAY,
      texts: ['A quieter interface helps a person keep their train of thought.'],
      url: 'https://example.com/conversation#answer-2',
      note: 'for the next review',
    };
    await createShareIntake({ pending: async () => [quote], complete: async () => {} }, h.store).run();
    const view = await mount(h);
    try {
      await act(async () => { fireEvent.changeText(screen.getByLabelText('capture'), '/quiet interface'); });
      await act(async () => { fireEvent.press(screen.getByText(quote.texts[0])); });
      expect(screen.getByText(`“${quote.texts[0]}”`)).toBeTruthy();
      expect(screen.getByRole('link', { name: 'open source · example.com' })).toBeTruthy();
      expect(screen.getByText(`a fragment · ${fullDate(quote.capturedAtMs)}`)).toBeTruthy();
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'continue' })); });
      const field = screen.getByLabelText('a new moment, dated now');
      const draft = 'keep capture on one surface';
      await h.db.execAsync("CREATE TEMP TRIGGER fail_link BEFORE INSERT ON continuations BEGIN SELECT RAISE(ABORT, 'write failed'); END;");
      await act(async () => { fireEvent.changeText(field, draft); fireEvent(field, 'submitEditing'); });
      expect(screen.getByDisplayValue(draft)).toBeTruthy();
      expect(screen.getByRole('alert')).toHaveTextContent('could not save the continuation. your words are still here.');
      expect((await h.store.loadRecord()).map((thought) => thought.id)).toEqual([quote.id]);

      await h.db.execAsync('DROP TRIGGER fail_link');
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'leave it' })); });
      const [continued, original] = await h.store.loadRecord();
      expect(continued).toMatchObject({ body: draft, at: T0, lineId: original.id });
      expect(original).toMatchObject({ selectedText: quote.texts[0], url: quote.url, body: quote.note });
      expect(await h.db.getFirstAsync('SELECT continues_id FROM continuations WHERE fragment_id = ?', continued.id))
        .toEqual({ continues_id: quote.id });
      expect(screen.getByText(`“${quote.texts[0]}”`)).toBeTruthy();
    } finally { view.unmount(); h.db.close(); }
  });

  it('compares shared originals by meaning only on request and shows the dated source', async () => {
    const h = harness();
    await migrate(h.db);
    const quote = 'Пусть экран оставляет паузы и не требует лишних действий.';
    const at = T0 - 900 * MS_DAY;
    await h.store.capture({
      body: 'на ревью',
      method: 'shared',
      origin: 'share',
      at,
      encounter: { urlRaw: 'https://example.com/discussion', selectedText: quote },
    });
    await h.store.capture({ body: 'частная запись о другом проекте' });
    let finish!: (value: { scores: number[] }) => void;
    const pending = new Promise<{ scores: number[] }>((resolve) => { finish = resolve; });
    const score = jest.mocked(scoreMeaning).mockClear()
      .mockResolvedValueOnce({ preparing: true })
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ scores: [0.96] });
    const previousState = AppState.currentState;
    AppState.currentState = 'active';
    const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0');
    const view = await mount(h);
    try {
      await act(async () => { fireEvent.changeText(screen.getByLabelText('capture'), '/идея про тихий интерфейс'); });
      const label = 'look in shared thoughts by meaning';
      expect(score).not.toHaveBeenCalled();
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: label })); });
      expect(screen.getByText(/meaning search is preparing on this device/)).toBeTruthy();
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: label })); });
      await act(async () => { fireEvent.changeText(screen.getByLabelText('capture'), '/оранжевый велосипед'); });
      await act(async () => { finish({ scores: [0.96] }); });
      expect(screen.queryByText(/possible match by meaning/)).toBeNull();
      await act(async () => { fireEvent.changeText(screen.getByLabelText('capture'), '/идея про тихий интерфейс'); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: label })); });
      expect(score).toHaveBeenLastCalledWith('идея про тихий интерфейс', [quote]);
      expect(screen.getByText(`${fullDate(at)} · example.com · possible match by meaning`)).toBeTruthy();
      await act(async () => { fireEvent.press(screen.getByText(quote)); });
      expect(screen.getByText(`“${quote}”`)).toBeTruthy();
      expect(screen.getByRole('link', { name: 'open source · example.com' })).toBeTruthy();
    } finally { view.unmount(); AppState.currentState = previousState; version.mockRestore(); h.db.close(); }
  });

  it.each(['missing', 'unavailable', 'rejected'] as const)('reports a %s meaning model separately from a completed search with no match', async (failure) => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'A quiet screen leaves room to think.', method: 'shared', origin: 'share' });
    const score = jest.mocked(scoreMeaning).mockReset();
    if (failure === 'rejected') score.mockRejectedValueOnce(new Error('Model compilation failed'));
    else score.mockResolvedValueOnce(failure === 'missing' ? null : { unavailable: true });
    score.mockResolvedValueOnce({ scores: [0.1] });
    const previousState = AppState.currentState;
    AppState.currentState = 'active';
    const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0');
    const view = await mount(h);
    try {
      await act(async () => { fireEvent.changeText(screen.getByLabelText('capture'), '/quiet interfaces without distraction'); });
      const search = () => fireEvent.press(screen.getByRole('button', { name: 'look in shared thoughts by meaning' }));
      await act(async () => { search(); });
      expect(screen.getByText('meaning search is unavailable on this device. you can still find exact words.')).toBeTruthy();
      expect(screen.queryByText('no clear match in shared thoughts.')).toBeNull();
      await act(async () => { search(); });
      expect(screen.getByText('no clear match in shared thoughts.')).toBeTruthy();
      expect(screen.queryByText(/meaning search is unavailable/)).toBeNull();
    } finally { view.unmount(); AppState.currentState = previousState; version.mockRestore(); h.db.close(); }
  });

  it('only shares the selected context and saves an AI reply as a dated, linked continuation', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'private material outside this handoff', at: T0 - 20 * MS_DAY });
    const source = 'https://example.com/conversation#original';
    const original = await h.store.capture({
      body: 'note for review', method: 'shared', origin: 'share', at: T0 - MS_DAY,
      encounter: { urlRaw: source, selectedText: 'Leave room for the first thought.' },
    });
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    jest.mocked(setStringAsync).mockClear();
    const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0');
    const view = await mount(h);
    try {
      await act(async () => { fireEvent.press(screen.getByText(original.body)); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'ask with AI' })); });
      expect(share).not.toHaveBeenCalled();
      expect(setStringAsync).not.toHaveBeenCalled();
      expect(getStringAsync).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('AI reply')).toBeNull();
      expect(screen.queryByLabelText('reply source link')).toBeNull();
      const question = 'How would this work on a small screen?';
      await act(async () => { fireEvent.changeText(screen.getByLabelText('question for AI'), question); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'share prompt' })); });
      expect(share).toHaveBeenCalledWith({ message:
        `My question:\n${question}\n\nContext for reference:\nSaved quotation:\nLeave room for the first thought.\n\nMy note:\n${original.body}`,
      });
      expect(await h.store.loadRecord()).toHaveLength(2);
      expect(screen.getByDisplayValue(question)).toBeTruthy();

      await act(async () => { fireEvent.press(screen.getByRole('checkbox', { name: 'include source link' })); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'copy prompt' })); });
      expect(setStringAsync).toHaveBeenCalledWith(expect.stringContaining(`Source link:\n${source}`), { ios: { localOnly: true } });
      expect(screen.getByText('prompt copied. paste it into your AI app.')).toBeTruthy();
      const reply = 'Keep the capture edge visible.\n' + 'A complete observation.\n'.repeat(500) + 'END REPLY';
      await h.db.execAsync("CREATE TEMP TRIGGER fail_ai_link BEFORE INSERT ON continuations BEGIN SELECT RAISE(ABORT, 'write failed'); END;");
      await act(async () => { fireEvent.press(screen.getByTestId('paste-ai-reply'), { type: 'text', text: reply }); });
      expect(screen.getByText(reply)).toBeTruthy();
      expect(screen.getByRole('alert')).toHaveTextContent('could not save the reply. try saving again.');
      expect(await h.store.loadRecord()).toHaveLength(2);

      await h.db.execAsync('DROP TRIGGER fail_ai_link');
      await act(async () => {
        const save = screen.getByRole('button', { name: 'try saving again' });
        fireEvent.press(save);
        fireEvent.press(save);
      });
      const replies = (await h.store.loadRecord()).filter((thought) => thought.origin === 'ai-reply');
      expect(replies).toHaveLength(1);
      const [saved] = replies;
      expect(saved).toMatchObject({ body: reply, method: 'shared', at: T0, url: null, lineId: original.id });
      expect(await h.db.getFirstAsync('SELECT continues_id FROM continuations WHERE fragment_id = ?', saved.id))
        .toEqual({ continues_id: original.id });
      expect(await h.store.getFragment(original.id)).toMatchObject({ body: original.body, url: source });
      expect(screen.getByText(/today.*AI reply/)).toBeTruthy();
      expect(getStringAsync).not.toHaveBeenCalled();
    } finally { view.unmount(); share.mockRestore(); version.mockRestore(); h.db.close(); }
  });

  it('conceals the AI composer during relock and restores its draft after unlock', async () => {
    const h = harness();
    await migrate(h.db);
    const moment = await h.store.capture({ body: 'a private original', at: T0 - MS_DAY });
    let allowed = true;
    const store = protectRecordStore(h.store, () => allowed);
    const privacy = { locked: false, busy: false, error: null, onUnlock: jest.fn() };
    const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.0');
    const view = await mount(h, { store, privacy });
    try {
      await act(async () => { fireEvent.press(screen.getByText(moment.body)); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'ask with AI' })); });
      const question = 'what can I do with this next?';
      await act(async () => { fireEvent.changeText(screen.getByLabelText('question for AI'), question); });
      await h.db.execAsync("CREATE TEMP TRIGGER fail_ai_relock BEFORE INSERT ON continuations BEGIN SELECT RAISE(ABORT, 'write failed'); END;");
      const reply = 'A reply retained while the Record is locked.';
      await act(async () => { fireEvent.press(screen.getByTestId('paste-ai-reply'), { type: 'text', text: reply }); });
      expect(screen.getByText(reply)).toBeTruthy();
      allowed = false;
      await act(async () => {
        view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} privacy={{ ...privacy, locked: true }} />);
      });
      expect(screen.queryByDisplayValue(question)).toBeNull();
      expect(screen.queryByText(moment.body)).toBeNull();
      expect(screen.queryByText(reply)).toBeNull();

      allowed = true;
      await act(async () => {
        view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} privacy={privacy} />);
      });
      await waitFor(() => expect(screen.getByDisplayValue(question)).toBeTruthy());
      expect(screen.getByText(reply)).toBeTruthy();
      expect(await h.store.loadRecord()).toHaveLength(1);
      await h.db.execAsync('DROP TRIGGER fail_ai_relock');
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'try saving again' })); });
      expect((await h.store.loadRecord()).filter((m) => m.origin === 'ai-reply')).toEqual([
        expect.objectContaining({ body: reply, lineId: moment.id }),
      ]);
    } finally { view.unmount(); version.mockRestore(); h.db.close(); }
  });

  it('leaves an unrelated search empty instead of presenting arbitrary private material', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'a long unrelated thought kept in the record' });
    await mount(h);

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('capture'), '/qzvmpk73019');
    });

    await waitFor(() => expect(screen.getByText('nothing with those words.')).toBeTruthy());
    expect(screen.queryByText('a long unrelated thought kept in the record')).toBeNull();
    expect(screen.queryByText('not this')).toBeNull();
    expect((await h.store.loadRecord()).map((m) => m.body)).toEqual([
      'a long unrelated thought kept in the record',
    ]);
    h.db.close();
  });

  it('holds a moment above the record, and lets it go again', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'boiler guy — Tues between 12 and 3' });
    await mount(h);

    await waitFor(() =>
      expect(screen.getByText('boiler guy — Tues between 12 and 3')).toBeTruthy()
    );
    await act(async () => {
      fireEvent.press(screen.getByText('boiler guy — Tues between 12 and 3'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('hold'));
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByText(/^held · from /)).toBeTruthy());
    expect((await h.store.heldIds()).length).toBe(1);

    await act(async () => {
      fireEvent.press(screen.getByText('release'));
      await Promise.resolve();
    });
    await waitFor(async () => expect((await h.store.heldIds()).length).toBe(0));
    h.db.close();
  });

  it('says how long a moment stays open to change', async () => {
    const h = harness();
    await migrate(h.db);
    await mount(h);

    const field = screen.getByLabelText('capture');
    await act(async () => {
      fireEvent.changeText(field, 'just landed');
    });
    await act(async () => {
      fireEvent(field, 'submitEditing');
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByText(/still yours to change · \d+s/)).toBeTruthy());

    await act(async () => {
      jest.advanceTimersByTime(12_000);
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByText(/still yours to change/)).toBeNull());
    h.db.close();
  });

  it('corrects in place, keeps the earlier wording, and does not move the moment', async () => {
    const h = harness();
    await migrate(h.db);
    const m = await h.store.capture({ body: 'pasta water too salty' });
    await mount(h);

    await waitFor(() => expect(screen.getByText('pasta water too salty')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('pasta water too salty'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('correct'));
    });

    // Correcting states its contract before you commit to it.
    await waitFor(() =>
      expect(screen.getByText('wording only · date and earlier wording stay')).toBeTruthy()
    );

    const editor = screen.getByLabelText('correct the wording');
    await act(async () => {
      fireEvent.changeText(editor, 'pasta water too salty again. less.');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('save'));
      await Promise.resolve();
    });

    await waitFor(async () => {
      const after = await h.store.getFragment(m.id);
      expect(after!.body).toBe('pasta water too salty again. less.');
      expect(after!.previousBody).toBe('pasta water too salty');
      expect(after!.at).toBe(m.at);
    });
    h.db.close();
  });

  it('plays the launch lockup on a cold start, and never blocks the field', async () => {
    const h = harness();
    await migrate(h.db);
    const view = render(
      <RecordApp store={h.store} bridge={h.bridge} {...defaults} coldStart />
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('chinotto')).toBeTruthy();
    expect(screen.getByLabelText('by PROBNAYA')).toBeTruthy();
    // The field is mounted and reachable underneath it from the first frame.
    expect(screen.getByLabelText('capture')).toBeTruthy();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(LAUNCH_HOLD);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(motion.launchOut + 50);
    });
    expect(screen.queryByText('chinotto')).toBeNull();
    view.unmount();
    h.db.close();
  });

  it('ends the launch animation as soon as the user starts typing', async () => {
    const h = harness();
    await migrate(h.db);
    const view = await mount(h, { coldStart: true });
    expect(screen.getByLabelText('by PROBNAYA')).toBeTruthy();
    const field = screen.getByLabelText('capture');
    fireEvent(field, 'focus');
    fireEvent.changeText(field, 'still here');
    expect(screen.queryByLabelText('by PROBNAYA')).toBeNull();
    expect(field.props.value).toBe('still here');
    view.unmount();
    h.db.close();
  });

  it('still plays the lockup when the fonts arrive after the record does', async () => {
    const h = harness();
    await migrate(h.db);

    // What actually happens on a launch: `coldStart` is `coldStart && fontsReady`, and the
    // record is drawn before the fonts are in. It arrives false and turns true a moment
    // later — which is exactly when nothing was looking, so the lockup never played.
    const view = render(
      <RecordApp store={h.store} bridge={h.bridge} {...defaults} coldStart={false} />
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText('chinotto')).toBeNull();

    // A production cold start can spend longer than the entire animation loading fonts.
    // That time must not consume the lockup's own hold once it finally becomes visible.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(LAUNCH_HOLD + 1_000);
    });

    await act(async () => {
      view.rerender(<RecordApp store={h.store} bridge={h.bridge} {...defaults} coldStart />);
      await Promise.resolve();
    });

    expect(screen.getByText('chinotto')).toBeTruthy();
    expect(screen.getByLabelText('capture')).toBeTruthy();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(LAUNCH_HOLD - 1);
    });
    expect(screen.getByLabelText('by PROBNAYA')).toBeTruthy();

    // Expiring the hold updates React state; the exit effect starts after that commit.
    // Flush it before advancing the animation's clock instead of relying on waitFor
    // to drive another round of fake timers after a combined hold/exit jump.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByLabelText('capture')).toBeTruthy();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(motion.launchOut + 50);
    });
    expect(screen.queryByText('chinotto')).toBeNull();

    // And it is once per launch: a later flip of the prop does not replay it.
    await act(async () => {
      view.rerender(
        <RecordApp store={h.store} bridge={h.bridge} {...defaults} coldStart={false} />
      );
    });
    await act(async () => {
      view.rerender(<RecordApp store={h.store} bridge={h.bridge} {...defaults} coldStart />);
      await Promise.resolve();
    });
    expect(screen.queryByText('chinotto')).toBeNull();
    view.unmount();
    h.db.close();
  });

  it.each([
    ['voice', { voiceOnOpen: true }],
    ['text', { captureRequest: 1 }],
  ] as const)('drops a visible lockup immediately for a %s widget request', async (_, request) => {
    const h = harness();
    await migrate(h.db);
    const props = { ...defaults, store: h.store, bridge: h.bridge, coldStart: true };
    const view = await mount(h, { coldStart: true });
    expect(screen.getByLabelText('by PROBNAYA')).toBeTruthy();

    view.rerender(<RecordApp {...props} {...request} />);
    expect(screen.queryByLabelText('by PROBNAYA')).toBeNull();
    view.rerender(<RecordApp {...props} />);
    expect(screen.queryByLabelText('by PROBNAYA')).toBeNull();
    view.unmount();
    h.db.close();
  });

  it('does not show the lockup when fonts arrive after a widget request', async () => {
    const h = harness();
    await migrate(h.db);
    const view = await mount(h, { captureRequest: 1 });
    view.rerender(<RecordApp store={h.store} bridge={h.bridge} {...defaults} coldStart />);
    expect(screen.queryByLabelText('by PROBNAYA')).toBeNull();
    view.unmount();
    h.db.close();
  });

  it('does not play the lockup on a warm resume', async () => {
    const h = harness();
    await migrate(h.db);
    await mount(h);
    expect(screen.queryByText('chinotto')).toBeNull();
    h.db.close();
  });
});

describe('visible Find', () => {
  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(T0); });
  afterEach(() => jest.useRealTimers());
  it('borrows the capture field and restores a draft without saving the query', async () => {
    const h = harness(); await migrate(h.db);
    const backRef = { current: null } as React.MutableRefObject<(() => boolean) | null>;
    const view = await mount(h, { backRef });
    const field = screen.getByLabelText('capture');
    await act(async () => { fireEvent.changeText(field, 'unfinished thought'); });
    await act(async () => { fireEvent.press(screen.getByLabelText('Find in the Record')); });
    expect(screen.getByLabelText('capture').props.value).toBe('/');
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('capture'), '/query');
      fireEvent(screen.getByLabelText('capture'), 'submitEditing');
    });
    expect(await h.store.loadRecord()).toEqual([]);
    await act(async () => { fireEvent.press(screen.getByLabelText('back to capture')); });
    expect(screen.getByLabelText('capture').props.value).toBe('unfinished thought');
    await act(async () => { fireEvent.press(screen.getByLabelText('Find in the Record')); });
    await act(async () => { expect(backRef.current?.()).toBe(true); });
    expect(screen.getByLabelText('capture').props.value).toBe('unfinished thought');
    view.unmount(); h.db.close();
  });
});

describe('first-week Returns on the real Record', () => {
  const originalState = AppState.currentState;
  beforeEach(() => {
    AppState.currentState = 'active';
    jest.useFakeTimers();
    jest.setSystemTime(T0);
  });
  afterEach(() => {
    AppState.currentState = originalState;
    jest.useRealTimers();
  });
  it('arrives after a relevant capture, survives remount and remembers let go', async () => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ id: 'old', body: 'a quiet place for thinking', at: T0 - 7 * 864e5 });
    let view = await mount(h);
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect(screen.queryByText(/^back from/)).toBeNull();
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('capture'), 'a quiet place for thinking again');
      fireEvent(screen.getByLabelText('capture'), 'submitEditing');
    });
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect(screen.getByText(/^back from/)).toBeTruthy();
    const id = (await h.store.returnStatus()).open!.id;
    view.unmount(); view = await mount(h);
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect(screen.getByText(/^back from/)).toBeTruthy();
    expect((await h.store.returnStatus()).open!.id).toBe(id);
    await act(async () => { fireEvent.press(screen.getByLabelText('let go')); });
    expect((await h.store.returnStatus()).open).toBeNull();
    view.unmount(); view = await mount(h);
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect(screen.queryByText(/^back from/)).toBeNull();
    expect(await h.store.getFragment('old')).not.toBeNull();
    view.unmount(); h.db.close();
  });
  it('does not spend a Return while somebody is searching or drafting', async () => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ id: 'old', body: 'a quiet place for thinking', at: T0 - 7 * 864e5 });
    await h.store.capture({ id: 'new', body: 'a quiet place for thinking again' });
    const view = await mount(h);
    await act(async () => { fireEvent.press(screen.getByLabelText('Find in the Record')); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect((await h.store.returnStatus()).open).toBeNull();
    await act(async () => { fireEvent.press(screen.getByLabelText('back to capture')); fireEvent.changeText(screen.getByLabelText('capture'), 'a draft'); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect((await h.store.returnStatus()).open).toBeNull();
    await act(async () => { fireEvent.changeText(screen.getByLabelText('capture'), ''); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect((await h.store.returnStatus()).open).not.toBeNull();
    view.unmount(); h.db.close();
  });

  it('opens the exact old thought with dated evidence and continues it as a new moment', async () => {
    const h = harness(); await migrate(h.db);
    const original = 'a quiet place for thinking\n\nwith nothing to prove';
    const oldAt = T0 - 900 * MS_DAY;
    await h.store.capture({ id: 'old', at: oldAt, body: original });
    await h.store.capture({ id: 'new', body: 'Looking for a Quiet place for thinking again' });
    const view = await mount(h);
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });

    expect(screen.queryByText(/^why it came back/)).toBeNull();
    const invitation = screen.getByRole('button', { name: /^back from .*a quiet place for thinking/ });
    await act(async () => { fireEvent.press(invitation); });

    expect(screen.getByText(new RegExp(`^${fullDate(oldAt)} ·`))).toBeTruthy();
    expect(screen.getByText('with nothing to prove')).toBeTruthy();
    expect(screen.getByText(`why it came back · ${fullDate(T0)}`)).toBeTruthy();
    expect(screen.getByText(/^you wrote “Quiet place for thinking” at /)).toBeTruthy();
    expect(screen.queryByText('a reminder you set')).toBeNull();
    expect((await h.store.returnStatus()).open).toBeNull();

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'continue' })); });
    const continuation = screen.getByLabelText('a new moment, dated now');
    await act(async () => {
      fireEvent.changeText(continuation, 'now I leave the window open');
      fireEvent(continuation, 'submitEditing');
    });
    const older = await h.store.getFragment('old');
    const later = (await h.store.loadRecord()).find((row) => row.body === 'now I leave the window open');
    expect(older).toMatchObject({ body: original, at: oldAt });
    expect(later?.at).toBeGreaterThan(oldAt);
    expect(later?.lineId).toBe('old');
    expect(screen.queryByText(/^why it came back/)).toBeNull();
    view.unmount(); h.db.close();
  });

  it('withdraws the shown reason if its source wording changes while reading', async () => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ id: 'old', body: 'past the old blue bridge', at: T0 - 9 * MS_DAY });
    await h.store.capture({ id: 'new', body: 'walk past the old blue bridge again' });
    const view = await mount(h);
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: /^back from/ })); });
    expect(screen.getByText(/^why it came back/)).toBeTruthy();

    await h.store.correct('new', 'take the next train home');
    await act(async () => {
      view.rerender(<RecordApp store={h.store} bridge={h.bridge} {...defaults} changedAt={1} />);
    });
    expect(screen.queryByText(/^why it came back/)).toBeNull();
    expect(screen.getByRole('button', { name: 'continue' })).toBeTruthy();
    view.unmount(); h.db.close();
  });

  it('keeps a returned middle moment visible in a folded Line', async () => {
    const h = harness(); await migrate(h.db);
    const oldAt = T0 - 300 * MS_DAY;
    const target = 'a corner that keeps the afternoon';
    const first = await h.store.capture({ body: 'first window', at: oldAt });
    let previous = first.id;
    for (let i = 1; i < 9; i += 1) {
      const moment = await h.store.continueFrom(previous, {
        body: i === 4 ? target : `window ${i}`,
        at: oldAt + i * MS_DAY,
      });
      previous = moment!.id;
    }
    await h.store.capture({ body: `I found ${target} again` });
    const view = await mount(h);
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: /^back from/ })); });

    expect(screen.getByText(new RegExp(`^${fullDate(oldAt + 4 * MS_DAY)} ·`))).toBeTruthy();
    expect(screen.getByText(/^why it came back/)).toBeTruthy();
    expect(screen.getAllByText(/^2 folded/)).toHaveLength(2);
    await act(async () => {
      fireEvent.press(screen.getAllByRole('button', { name: /^2 folded .* unfold$/ })[0]);
    });
    expect(screen.queryByText(/^2 folded/)).toBeNull();
    view.unmount(); h.db.close();
  });

  it('waits for the foreground edge and does not surface while the capture field has focus', async () => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ id: 'old', body: 'the empty Sunday street', at: T0 - 40 * MS_DAY });
    await h.store.capture({ id: 'new', body: 'back on the empty Sunday street' });
    const view = await mount(h, { returnCovered: true });
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect((await h.store.returnStatus()).open).toBeNull();
    await act(async () => {
      view.rerender(<RecordApp store={h.store} bridge={h.bridge} {...defaults} />);
      fireEvent(screen.getByLabelText('capture'), 'focus');
      await jest.advanceTimersByTimeAsync(1700);
    });
    expect((await h.store.returnStatus()).open).toBeNull();
    await act(async () => { fireEvent(screen.getByLabelText('capture'), 'blur'); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
    expect(screen.getByRole('button', { name: /^back from/ })).toBeTruthy();
    view.unmount(); h.db.close();
  });

});


describe('protected Record', () => {
  it.each(['light', 'dark'] as const)('restores %s status-bar content after cancelled authentication without losing capture', async (choice) => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ body: 'private history' });
    const read = jest.spyOn(h.store, 'loadRecord');
    const style = jest.spyOn(StatusBar, 'setBarStyle').mockImplementation(() => {});
    const scheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    await AsyncStorage.setItem('chinotto.record.appearance', JSON.stringify({ choice, contrast: false }));
    const store = protectRecordStore(h.store, () => false);
    const privacy = { locked: true, busy: true, error: null, onUnlock: jest.fn() };
    const ui = (busy: boolean) => <AppearanceProvider><RecordApp {...defaults}
      store={store} bridge={h.bridge} privacy={{ ...privacy, busy }} /></AppearanceProvider>;
    const view = render(ui(true));
    await waitFor(() => expect(screen.getByLabelText('capture').props.keyboardAppearance).toBe(choice));
    const field = screen.getByLabelText('capture');
    fireEvent.changeText(field, 'unfinished after cancellation');
    style.mockClear();
    view.rerender(ui(false));
    expect(style).toHaveBeenLastCalledWith(choice === 'light' ? 'dark-content' : 'light-content', false);
    expect(screen.getByLabelText('capture')).toBe(field);
    expect(field.props.value).toBe('unfinished after cancellation');
    expect(screen.queryByText('private history')).toBeNull();
    expect(read).not.toHaveBeenCalled();
    view.unmount(); h.db.close();
    style.mockRestore(); scheme.mockRestore();
    await AsyncStorage.removeItem('chinotto.record.appearance');
  });

  it('keeps opening feedback until the authenticated read finishes, without gating capture', async () => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ body: 'private history' });
    const rows = await h.store.loadRecord();
    let finishRead!: (value: typeof rows) => void;
    jest.spyOn(h.store, 'loadRecord').mockImplementation(() => new Promise((resolve) => { finishRead = resolve; }));
    let open = false;
    const store = protectRecordStore(h.store, () => open);
    const privacy = { locked: true, busy: true, error: null, onUnlock: jest.fn() };
    const view = await mount(h, { store, privacy });
    fireEvent.changeText(screen.getByLabelText('capture'), 'unfinished thought');
    open = true;
    await act(async () => {
      view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge}
        privacy={{ ...privacy, locked: false, busy: false }} />);
    });
    expect(screen.getByRole('progressbar', { name: 'Opening the Record' })).toBeTruthy();
    expect(screen.queryByText('private history')).toBeNull();
    fireEvent.changeText(screen.getByLabelText('capture'), 'still typing while opening');
    await act(async () => { finishRead(rows); });
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('private history')).toBeTruthy();
    expect(screen.getByLabelText('capture').props.value).toBe('still typing while opening');
    view.unmount(); h.db.close();
  });

  it('shows opening feedback during authentication without reading history or losing capture', async () => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ body: 'private history' });
    const read = jest.spyOn(h.store, 'loadRecord');
    const store = protectRecordStore(h.store, () => false);
    const privacy = { locked: true, busy: false, error: null, onUnlock: jest.fn() };
    const view = await mount(h, { store, privacy });
    fireEvent.changeText(screen.getByLabelText('capture'), 'unfinished thought');
    view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} privacy={{ ...privacy, busy: true }} />);
    expect(screen.getByRole('progressbar', { name: 'Opening the Record' })).toBeTruthy();
    expect(screen.getByLabelText('capture').props.value).toBe('unfinished thought');
    expect(read).not.toHaveBeenCalled();
    expect(screen.queryByText('private history')).toBeNull();
    // Cancelling ends the feedback immediately, retaining capture and the retry action.
    view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} privacy={privacy} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByLabelText('capture').props.value).toBe('unfinished thought');
    expect(screen.getByLabelText('open the record').props.accessibilityState?.disabled).not.toBe(true);
    view.unmount(); h.db.close();
  });

  it.each(['new locked capture', '/new locked capture'])('keeps cold history unread while saving %s without disclosure', async (wording) => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ body: 'private history' });
    const read = jest.spyOn(h.store, 'loadRecord');
    const store = protectRecordStore(h.store, () => false);
    const onUnlock = jest.fn();
    await mount(h, { store, privacy: { locked: true, busy: false, error: null, onUnlock } });
    expect(read).not.toHaveBeenCalled();
    expect(screen.queryByText('private history')).toBeNull();
    fireEvent.changeText(screen.getByLabelText('capture'), wording);
    await act(async () => { fireEvent.press(screen.getByLabelText('leave it')); });
    expect(screen.getByText('saved on this phone.')).toBeTruthy();
    expect(screen.queryByText(wording)).toBeNull();
    fireEvent.press(screen.getByLabelText('open the record'));
    expect(onUnlock).toHaveBeenCalledTimes(1);
    expect((await h.store.loadRecord()).map((m) => m.body)).toContain(wording);
    h.db.close();
  });

  it('preserves capture and Find wording across locking and authentication', async () => {
    const h = harness(); await migrate(h.db);
    await h.store.capture({ body: 'private history' });
    let open = true;
    const store = protectRecordStore(h.store, () => open);
    const view = await mount(h, { store });
    fireEvent.changeText(screen.getByLabelText('capture'), 'unfinished capture');
    fireEvent.press(screen.getByLabelText('Find in the Record'));
    fireEvent.changeText(screen.getByLabelText('capture'), '/private');
    open = false;
    view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge}
      privacy={{ locked: true, busy: false, error: null, onUnlock: () => {} }} />);
    expect(screen.queryByText('private history')).toBeNull();
    expect(screen.getByLabelText('capture').props.value).toBe('unfinished capture');
    fireEvent.changeText(screen.getByLabelText('capture'), 'unfinished capture, later');
    open = true;
    await act(async () => { view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} />); });
    expect(screen.getByLabelText('capture').props.value).toBe('/private');
    fireEvent.press(screen.getByLabelText('back to capture'));
    expect(screen.getByLabelText('capture').props.value).toBe('unfinished capture, later');
    h.db.close();
  });
});


describe('thought actions menu', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(T0);
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue('26.0');
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('uses one menu to schedule and edit a reminder, enter quiet reading, and look for a connection', async () => {
    const h = harness();
    await migrate(h.db);
    await h.store.capture({ body: 'sorting is procrastination with a clear conscience' });
    const thought = await h.store.capture({ body: 'conscience, procrastination, sorting: three words together' });
    const ios = testReminderNotifications('granted');
    const reminders = createReminders(h.db, ios.notifications, () => 'menu-reminder');
    const view = await mount(h, { reminders });
    const menu = () => screen.getByRole('button', { name: 'thought actions' });

    expect(screen.queryByRole('button', { name: 'thought actions' })).toBeNull();
    await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
    await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
    for (const name of ['remind me', 'quiet reading', 'look for a connection', 'ask with AI']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }

    fireEvent.press(menu());
    expect(screen.getByRole('button', { name: 'ask with AI' })).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'remind me' })); });
    expect(screen.queryByRole('button', { name: 'thought actions' })).toBeNull();
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'set reminder' })); });
    expect(await reminders.get(thought.id)).not.toBeNull();
    fireEvent.press(menu());
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: /^reminder · / })); });
    expect(screen.getByRole('button', { name: /postpone one day/ })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'close' }));

    fireEvent.press(menu());
    fireEvent.press(screen.getByRole('button', { name: 'quiet reading' }));
    expect(screen.queryByRole('button', { name: 'thought actions' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'exit quiet reading' }));

    fireEvent.press(menu());
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'look for a connection' })); });
    expect(screen.getByRole('button', { name: /^another thought .*clear conscience/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'look for a connection' })).toBeNull();

    view.unmount();
    h.db.close();
  });

  it('keeps the menu reachable at large text sizes and puts it away while writing', async () => {
    const h = harness();
    await migrate(h.db);
    const thought = await h.store.capture({ body: 'letting the morning stay quiet' });
    const initial = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
    const setFontScale = (fontScale: number) => Dimensions.set({
      window: { ...initial.window, fontScale },
      screen: { ...initial.screen, fontScale },
    });
    setFontScale(3.5);
    const view = await mount(h);
    try {
      await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
      await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
      const header = () => StyleSheet.flatten(screen.getByTestId('thought-reader-header').props.style);
      const menu = () => screen.getByRole('button', { name: 'thought actions' });
      expect(header().flexDirection).toBe('column');
      fireEvent.press(menu());
      expect(screen.getByRole('button', { name: 'quiet reading' })).toBeTruthy();

      await act(async () => { setFontScale(1); });
      expect(header().flexDirection).toBe('row');
      fireEvent.press(menu());
      expect(screen.getByRole('button', { name: 'quiet reading' })).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: 'continue' }));
      expect(screen.getByLabelText('a new moment, dated now')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'thought actions' })).toBeNull();
    } finally {
      view.unmount();
      Dimensions.set(initial);
      h.db.close();
    }
  });
});

describe('quiet reading', () => {
  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(T0); });
  afterEach(() => jest.useRealTimers());

  it('leaves the Line and continuation visible and restores the reader on exit', async () => {
    const h = harness(); await migrate(h.db);
    const old = await h.store.capture({ body: 'past morning under the trees', at: T0 - 90 * MS_DAY });
    const current = (await h.store.continueFrom(old.id, { body: 'a slower morning today' }))!;
    const view = await mount(h);
    await act(async () => { fireEvent.press(screen.getByText(current.body)); });
    await act(async () => { fireEvent.press(screen.getByText(current.body)); });
    expect(screen.getByRole('button', { name: 'look for a connection' })).toBeTruthy();
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
    fireEvent.scroll(screen.getByTestId('thought-reader'), { nativeEvent: { contentOffset: { x: 0, y: 120 } } });

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'quiet reading' })); });
    expect(screen.getByRole('button', { name: 'exit quiet reading' })).toBeTruthy();
    expect(screen.queryByLabelText('capture')).toBeNull();
    expect(screen.getByText('past morning under the trees')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'look for a connection' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'hold' })).toBeNull();
    fireEvent.scroll(screen.getByTestId('thought-reader'), { nativeEvent: { contentOffset: { x: 0, y: 40 } } });

    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'continue' })); });
    fireEvent.changeText(screen.getByLabelText('a new moment, dated now'), 'a draft in the same Line');
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'exit quiet reading' })); });
    await act(async () => { await jest.advanceTimersByTimeAsync(32); });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 120, animated: false });
    scrollTo.mockRestore();
    expect(screen.getByLabelText('a new moment, dated now').props.value).toBe('a draft in the same Line');
    expect(screen.getByRole('button', { name: '‹ Record' })).toBeTruthy();
    expect(screen.getByLabelText('capture')).toBeTruthy();
    expect(await h.store.loadRecord()).toHaveLength(2);
    view.unmount(); h.db.close();
  });

  it('conceals a quiet draft on relock and restores it after unlock or platform Back', async () => {
    const h = harness(); await migrate(h.db);
    const thought = await h.store.capture({ body: 'private reading on Sunday' });
    let unlocked = true;
    const store = protectRecordStore(h.store, () => unlocked);
    const backRef = { current: null as (() => boolean) | null };
    const privacy = { locked: false, busy: false, error: null, onUnlock: jest.fn() };
    const view = await mount(h, { store, backRef, privacy });
    await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
    await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'quiet reading' })); });
    fireEvent.scroll(screen.getByTestId('thought-reader'), { nativeEvent: { contentOffset: { x: 0, y: 80 } } });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'continue' })); });
    fireEvent.changeText(screen.getByLabelText('a new moment, dated now'), 'keep these exact words');

    unlocked = false;
    view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} backRef={backRef}
      privacy={{ ...privacy, locked: true }} />);
    expect(screen.queryByText(thought.body)).toBeNull();
    expect(screen.queryByLabelText('a new moment, dated now')).toBeNull();
    expect(backRef.current?.()).toBe(false);

    unlocked = true;
    await act(async () => {
      view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} backRef={backRef} privacy={privacy} />);
    });
    expect(screen.getByRole('button', { name: 'exit quiet reading' })).toBeTruthy();
    expect(screen.getByTestId('thought-reader').props.contentOffset).toEqual({ x: 0, y: 80 });
    expect(screen.getByLabelText('a new moment, dated now').props.value).toBe('keep these exact words');
    await act(async () => { expect(backRef.current?.()).toBe(true); });
    expect(screen.queryByRole('button', { name: 'exit quiet reading' })).toBeNull();
    expect(screen.getByLabelText('a new moment, dated now').props.value).toBe('keep these exact words');
    view.unmount(); h.db.close();
  });

  it('keeps quiet reading active after a dated continuation is saved', async () => {
    const h = harness(); await migrate(h.db);
    const thought = await h.store.capture({ body: 'the window was open' });
    const view = await mount(h);
    await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
    await act(async () => { fireEvent.press(screen.getByText(thought.body)); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'quiet reading' })); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'continue' })); });
    const draft = screen.getByLabelText('a new moment, dated now');
    await act(async () => {
      jest.setSystemTime(T0 + 60000);
      fireEvent.changeText(draft, 'the room finally felt like mine');
      fireEvent(draft, 'submitEditing');
    });
    expect(screen.getByRole('button', { name: 'exit quiet reading' })).toBeTruthy();
    expect(await h.store.loadRecord()).toEqual([
      expect.objectContaining({ body: 'the room finally felt like mine', at: T0 + 60000, lineId: thought.id }),
      expect.objectContaining({ body: thought.body, at: T0, lineId: thought.id }),
    ]);
    view.unmount(); h.db.close();
  });

  it('stacks reader controls at large text sizes and keeps a quiet draft through a size change', async () => {
    const h = harness(); await migrate(h.db);
    const original = await h.store.capture({ body: 'a blue cup on the windowsill', at: T0 - 90 * MS_DAY });
    const current = (await h.store.continueFrom(original.id, { body: 'I still remember it' }))!;
    const initial = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
    const setFontScale = (fontScale: number) => Dimensions.set({
      window: { ...initial.window, fontScale },
      screen: { ...initial.screen, fontScale },
    });

    setFontScale(3.5);
    const view = await mount(h);
    try {
      await act(async () => { fireEvent.press(screen.getByText(current.body)); });
      await act(async () => { fireEvent.press(screen.getByText(current.body)); });
      const reader = screen.getByTestId('thought-reader');
      const continueButton = () => screen.getByRole('button', { name: 'continue' });
      const readerLayout = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style).flexDirection;
      expect(readerLayout('thought-reader-header')).toBe('column');
      expect(readerLayout('thought-reader-actions')).toBe('column');

      await act(async () => { setFontScale(1); });
      expect(screen.getByTestId('thought-reader')).toBe(reader);
      expect(readerLayout('thought-reader-header')).toBe('row');
      expect(readerLayout('thought-reader-actions')).toBe('row');

      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'quiet reading' })); });
      await act(async () => { fireEvent.press(continueButton()); });
      const draft = screen.getByLabelText('a new moment, dated now');
      fireEvent.changeText(draft, 'the cup is still here');
      await act(async () => { setFontScale(3.5); });
      expect(screen.getByLabelText('a new moment, dated now')).toBe(draft);
      expect(draft.props.value).toBe('the cup is still here');
      expect(screen.getByRole('button', { name: 'exit quiet reading' })).toBeTruthy();
    } finally {
      view.unmount();
      Dimensions.set(initial);
      h.db.close();
    }
  });
});

describe('thought reminders through the reader', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(T0);
  });
  afterEach(() => jest.useRealTimers());

  it('keeps the chosen time through denial, then sets, postpones and cancels one alert', async () => {
    const h = harness();
    await migrate(h.db);
    const thought = await h.store.capture({ body: 'read this on the walk' });
    const ios = testReminderNotifications('ask');
    let sequence = 0;
    const reminders = createReminders(h.db, ios.notifications, () => `fixture-${++sequence}`);
    const view = await mount(h, { reminders });

    expect(ios.notifications.requestPermission).not.toHaveBeenCalled();
    expect(screen.queryByText('remind me')).toBeNull();
    fireEvent.press(screen.getByText(thought.body));
    fireEvent.press(screen.getByText(thought.body));
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'remind me' })); });
    const chosen = reminderPresets(T0)[1].at;
    expect(screen.getAllByText(reminderTime(chosen)).length).toBeGreaterThan(0);
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'set reminder' })); });
    expect(screen.getByText('a reminder on this iphone')).toBeTruthy();
    expect(ios.notifications.requestPermission).not.toHaveBeenCalled();
    ios.setPermission('denied');
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'continue to system prompt' })); });
    expect(screen.getByText('notifications are off')).toBeTruthy();
    expect(screen.getAllByText(reminderTime(chosen)).length).toBeGreaterThan(0);
    expect(await reminders.get(thought.id)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: /open iPhone Settings/ }));
    expect(defaults.voice.openSystemSettings).toHaveBeenCalled();

    ios.setPermission('granted');
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'check and set reminder' })); });
    expect((await reminders.get(thought.id))?.at).toBe(chosen);
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: /^reminder · / })); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: /postpone one day/ })); });
    expect((await reminders.get(thought.id))?.at).toBe(postponeReminder(chosen));
    expect(ios.armed.size).toBe(1);
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: /^reminder · / })); });
    fireEvent.press(screen.getByRole('button', { name: 'cancel reminder ›' }));
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'cancel reminder' })); });
    expect(await reminders.get(thought.id)).toBeNull();
    expect(ios.armed.size).toBe(0);
    expect(screen.getAllByText(thought.body).length).toBeGreaterThan(0);
    view.unmount();
    h.db.close();
  });

  it('waits for device protection before following the alert and retains the capture draft', async () => {
    const h = harness();
    await migrate(h.db);
    const thought = await h.store.capture({ body: 'only after unlocking' });
    const ios = testReminderNotifications();
    const reminders = createReminders(h.db, ios.notifications, () => 'fixture');
    const saved = await reminders.save(thought.id, T0 + 60_000);
    jest.setSystemTime(T0 + 120_000);
    const resolve = jest.spyOn(reminders, 'resolve');
    const onReminderHandled = jest.fn();
    let open = false;
    const store = protectRecordStore(h.store, () => open);
    const privacy = { locked: true, busy: false, error: null, onUnlock: jest.fn() };
    const reminderRequest = { id: saved.reminder.id, source: 'notification' as const };
    const view = await mount(h, { store, privacy, reminders, reminderRequest, onReminderHandled });
    fireEvent.changeText(screen.getByLabelText('capture'), 'my unfinished thought');
    expect(screen.queryByText(thought.body)).toBeNull();
    expect(resolve).not.toHaveBeenCalled();

    open = true;
    await act(async () => {
      view.rerender(<RecordApp {...defaults} store={store} bridge={h.bridge} reminders={reminders}
        reminderRequest={reminderRequest} onReminderHandled={onReminderHandled} privacy={{ ...privacy, locked: false }} />);
    });
    expect(screen.getByText('a reminder you set')).toBeTruthy();
    expect(onReminderHandled).toHaveBeenCalledWith(reminderRequest, true);
    expect(screen.getByLabelText('capture').props.value).toBe('my unfinished thought');
    view.unmount();
    h.db.close();
  });

  it('manages an upcoming reminder from Settings, then returns to the list without consuming it', async () => {
    const h = harness();
    await migrate(h.db);
    const thought = await h.store.capture({ body: 'revise the reminder for this thought' });
    const ios = testReminderNotifications();
    const reminders = createReminders(h.db, ios.notifications, () => 'fixture');
    const saved = await reminders.save(thought.id, T0 + 600_000);
    const reminderRequest = { id: saved.reminder.id, source: 'scheduled' as const };
    const onReminderHandled = jest.fn();
    const onReturnToScheduled = jest.fn();
    const view = await mount(h, { reminders, reminderRequest, onReminderHandled, onReturnToScheduled });
    try {
      expect(screen.getByRole('button', { name: /change time/ })).toBeTruthy();
      expect(await reminders.get(thought.id)).toEqual(saved.reminder);
      expect(onReminderHandled).toHaveBeenCalledWith(reminderRequest, false);
      // The parent clears the command once it has opened the matching overlay.
      await act(async () => {
        view.rerender(<RecordApp {...defaults} store={h.store} bridge={h.bridge}
          reminders={reminders} onReturnToScheduled={onReturnToScheduled} />);
      });
      fireEvent.press(screen.getByRole('button', { name: 'close' }));
      expect(onReturnToScheduled).toHaveBeenCalledTimes(1);
      expect(ios.armed.get(saved.reminder.id)).toBe(saved.reminder.at);
    } finally { view.unmount(); h.db.close(); }
  });

  it('lets someone keep a chosen time inside the app when alerts are denied', async () => {
    const h = harness();
    await migrate(h.db);
    const thought = await h.store.capture({ body: 'an in-app reminder' });
    const ios = testReminderNotifications('denied');
    const reminders = createReminders(h.db, ios.notifications, () => 'fixture');
    const view = await mount(h, { reminders });
    try {
      fireEvent.press(screen.getByText(thought.body));
      fireEvent.press(screen.getByText(thought.body));
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'remind me' })); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'set reminder' })); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'keep in chinotto' })); });
      expect((await reminders.get(thought.id))?.delivery).toBe('in-app');
      expect(screen.getByText('saved in scheduled reminders · no alert')).toBeTruthy();
      expect(ios.notifications.schedule).not.toHaveBeenCalled();
    } finally { view.unmount(); h.db.close(); }
  });

});
