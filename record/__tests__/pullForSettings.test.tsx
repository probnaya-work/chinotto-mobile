/**
 * Settings has to be findable.
 *
 * It is reached by pulling down from the top edge, and the strip that takes the pull used
 * to draw nothing at all until it was already being pulled — so sync, the account, the
 * devices and everything else behind it were unreachable unless somebody told you the
 * gesture existed. The first person to run the build on a phone said exactly that.
 *
 * The words are there until the pull has worked once. The mark stays after that, because a
 * handle you can see is the difference between a gesture and a secret.
 */

import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { selectionAsync } from 'expo-haptics';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { createBridge } from '../bridge';
import { createRecordStore } from '../store';
import { RecordApp } from '../RecordApp';
import { frame } from '../ui/tokens';

const KEY = '@chinotto/pull_for_settings_found_v1';

const defaults = {
  coldStart: false,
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

async function mount(onOpenSettings = jest.fn()) {
  const db = openTestDb();
  await migrate(db);
  const store = createRecordStore(db, { newId: () => 'f1' });
  const bridge = createBridge(db, { now: () => Date.now(), tombstone: async () => {} });
  render(<RecordApp store={store} bridge={bridge} {...defaults} onOpenSettings={onOpenSettings} />);
  await act(async () => {
    await Promise.resolve();
  });
  return { db, onOpenSettings };
}

/** One pull, far enough to cross the threshold. */
function beginPull() {
  const strip = screen.getByTestId('pull-strip');
  const y = frame.statusBarHeight + 8;
  const touch = (dx = 0, dy = 0) => ({ nativeEvent: { pageX: 24 + dx, pageY: y + dy } });
  fireEvent(strip, 'responderGrant', touch());
  return {
    move: (dx: number, dy: number) => fireEvent(strip, 'responderMove', touch(dx, dy)),
    release: (dx = 0, dy = 0) => fireEvent(strip, 'responderRelease', touch(dx, dy)),
    cancel: () => fireEvent(strip, 'responderTerminate', touch()),
  };
}

function animatedNumber(value: number | { __getValue(): number }) {
  return typeof value === 'number' ? value : value.__getValue();
}

function viewportTop() {
  return animatedNumber(StyleSheet.flatten(screen.getByTestId('record-viewport').props.style).top);
}

describe('finding settings', () => {
  beforeEach(async () => {
    await AsyncStorage.removeItem(KEY);
  });

  it('says how, until it has been done once', async () => {
    const h = await mount();
    await waitFor(() => expect(screen.getByText('tap or pull for settings')).toBeTruthy());

    const pull = beginPull();
    act(() => pull.move(0, frame.pullThreshold + 10));
    expect(screen.getByText('release for settings')).toBeTruthy();
    expect(h.onOpenSettings).not.toHaveBeenCalled();
    act(() => pull.release(0, frame.pullThreshold + 10));
    expect(h.onOpenSettings).toHaveBeenCalled();

    // Having worked once, it stops saying so.
    await waitFor(() => expect(screen.queryByText('tap or pull for settings')).toBeNull());
    await waitFor(async () => expect(await AsyncStorage.getItem(KEY)).toBe('1'));
    h.db.close();
  });

  it('does not say it again on the next launch', async () => {
    await AsyncStorage.setItem(KEY, '1');
    const h = await mount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText('tap or pull for settings')).toBeNull();
    // The strip is still there, and still works.
    act(() => beginPull().release());
    expect(h.onOpenSettings).toHaveBeenCalled();
    h.db.close();
  });

  it('leaves settings closed when a pull reverses, is interrupted, or moves sideways', async () => {
    const h = await mount();
    act(() => {
      const reversed = beginPull();
      reversed.move(0, frame.pullThreshold + 10);
      reversed.release();
      const interrupted = beginPull();
      interrupted.move(0, frame.pullThreshold + 10);
      interrupted.cancel();
      const sideways = beginPull();
      sideways.move(160, frame.pullThreshold + 10);
      sideways.release(160, frame.pullThreshold + 10);
    });
    expect(h.onOpenSettings).not.toHaveBeenCalled();
    expect(screen.queryByText('release for settings')).toBeNull();
    h.db.close();
  });

  it('ticks once per touch when the pull first becomes ready', async () => {
    const h = await mount();
    const tick = jest.mocked(selectionAsync);
    tick.mockClear();
    act(() => beginPull().release());
    expect(tick).not.toHaveBeenCalled();

    const pull = beginPull();
    act(() => pull.move(160, frame.pullThreshold + 10));
    act(() => pull.move(0, frame.pullThreshold - 1));
    expect(tick).not.toHaveBeenCalled();
    act(() => pull.move(0, frame.pullThreshold));
    expect(screen.getByText('release for settings')).toBeTruthy();
    expect(tick).toHaveBeenCalledTimes(1);
    act(() => pull.move(0, frame.pullThreshold + 30));
    act(() => pull.move(0, frame.pullThreshold - 1));
    act(() => pull.move(0, frame.pullThreshold));
    act(() => pull.cancel());
    expect(tick).toHaveBeenCalledTimes(1);

    const next = beginPull();
    act(() => next.move(0, frame.pullThreshold));
    act(() => next.release(0, frame.pullThreshold));
    expect(tick).toHaveBeenCalledTimes(2);
    h.db.close();
  });

  it('leaves the record room to begin below the strip', () => {
    // The record used to start at 64, which is above the bottom of the grab strip, so
    // whatever the strip drew landed on top of the oldest visible material.
    expect(frame.top).toBeGreaterThanOrEqual(frame.statusBarHeight + frame.pullStripHeight);
  });

  it('keeps scrolling material below the hint as its measured height grows and shrinks', async () => {
    const h = await mount();
    await screen.findByText('tap or pull for settings');
    const strip = screen.getByTestId('record-top-strip');
    const measure = (height: number) => fireEvent(strip, 'layout', {
      nativeEvent: { layout: { x: 0, y: frame.statusBarHeight, width: 320, height } },
    });

    // Native text layout wraps at accessibility sizes and on narrower screens. The
    // viewport must follow its real height, including when that preference changes live.
    measure(128.4);
    expect(viewportTop()).toBe(frame.statusBarHeight + 129);
    measure(frame.pullStripHeight);
    expect(viewportTop()).toBe(frame.top);
    measure(Number.NaN);
    expect(viewportTop()).toBe(frame.top);
    h.db.close();
  });

  it('keeps the measured clearance throughout a pull and restores it when the pull reverses', async () => {
    const h = await mount();
    await screen.findByText('tap or pull for settings');
    fireEvent(screen.getByTestId('record-top-strip'), 'layout', {
      nativeEvent: { layout: { height: 84 } },
    });
    const restingTop = viewportTop();
    const handleOffset = () => animatedNumber(
      StyleSheet.flatten(screen.getByTestId('pull-strip-content').props.style).transform[0].translateY,
    );

    const pull = beginPull();
    for (const distance of [30, frame.pullThreshold + 10, 0]) {
      act(() => pull.move(0, distance));
      expect(viewportTop() - restingTop).toBe(handleOffset());
      if (distance > 0) expect(viewportTop()).toBeGreaterThan(restingTop);
    }
    act(() => pull.release());
    expect(viewportTop()).toBe(restingTop);
    expect(h.onOpenSettings).not.toHaveBeenCalled();
    h.db.close();
  });

  it('opens the same Settings surface through standard accessibility activation', async () => {
    const h = await mount();
    const strip = screen.getByTestId('pull-strip');
    expect(strip.props.accessible).toBe(true);
    expect(strip.props.accessibilityRole).toBe('button');
    expect(strip.props.accessibilityLabel).toBe('Settings');
    act(() => fireEvent(strip, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } }));
    expect(h.onOpenSettings).toHaveBeenCalledTimes(1);
    h.db.close();
  });
});
