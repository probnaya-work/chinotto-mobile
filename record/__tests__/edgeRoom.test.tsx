// Capture floats over scrolled rows. The resting position of the newest
// thought must still clear the entire measured capture area.
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { createBridge } from '../bridge';
import { createRecordStore } from '../store';
import { RecordApp } from '../RecordApp';
import { frame } from '../ui/tokens';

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

function floor(): number {
  const list = screen.getByTestId('record-scroll');
  const reserved = StyleSheet.flatten(list.props.contentContainerStyle).paddingTop;
  const glass = screen.getByTestId('capture-backdrop', { includeHiddenElements: true });
  expect(StyleSheet.flatten(glass.props.style).height).toBe(reserved);
  expect(glass.props.pointerEvents).toBe('none');
  return reserved;
}

function reportEdgeHeight(height: number) {
  fireEvent(screen.getByTestId('edge'), 'layout', { nativeEvent: { layout: { height } } });
}

describe('how much room the record leaves the edge', () => {
  let db: ReturnType<typeof openTestDb>;

  beforeEach(async () => {
    db = openTestDb();
    await migrate(db);
    const store = createRecordStore(db, { newId: () => 'f1' });
    const bridge = createBridge(db, { now: () => Date.now(), tombstone: async () => {} });
    render(<RecordApp store={store} bridge={bridge} {...defaults} />);
    await act(async () => {});
  });

  it('starts at the frame\'s own figure, so nothing moves at launch', () => {
    expect(floor()).toBe(frame.bottom);
  });

  it('keeps multiline capture and its backdrop aligned without shortening the scroll view', () => {
    const viewport = () => StyleSheet.flatten(screen.getByTestId('record-viewport').props.style).bottom;
    const initial = viewport();
    act(() => reportEdgeHeight(284));
    expect(floor()).toBe(284);
    expect(viewport()).toEqual(initial);
  });

  it('gets out of the way when the edge grows', () => {
    // The reservation grows with notices and multiline input.
    act(() => reportEdgeHeight(frame.bottom + 48));
    expect(floor()).toBe(frame.bottom + 48);
  });

  it('comes back when the edge is quiet again', () => {
    act(() => reportEdgeHeight(frame.bottom + 48));
    act(() => reportEdgeHeight(frame.bottom));
    expect(floor()).toBe(frame.bottom);
  });

  it('never gives back less than the design asks for', () => {
    // A measurement smaller than the frame's own bottom is not a reason to let the record
    // run under the edge; the figure is a floor, not a guess.
    act(() => reportEdgeHeight(40));
    expect(floor()).toBe(frame.bottom);
  });
});
