import React from 'react';
import { AccessibilityInfo, Animated, Dimensions, Text } from 'react-native';
import { render, screen, waitFor } from '@testing-library/react-native';
import { depthRange } from '../ui/RecordDepth';
import { captureStops, RecordMist } from '../ui/RecordMist';

afterEach(() => jest.restoreAllMocks());

it('keeps the soft edge at the same distance from Capture as a draft grows', () => {
  const short = captureStops(160);
  const expanded = captureStops(300);
  expect(short[0]).toBe(0);
  expect(short[6]).toBeLessThan(1);
  expanded.forEach((value, i) => {
    if (i > 0) expect(value).toBeGreaterThan(expanded[i - 1]);
    expect(value * (300 + 68)).toBeCloseTo(short[i] * (160 + 68));
  });
});

it('measures from the visible capture edge as the keyboard and scroll position change', () => {
  const full = depthRange(600, 600, 18);
  const half = depthRange(600, 300, 18);
  expect(full.inputRange).toEqual([24, 276]);
  expect(half.inputRange).toEqual([312, 438]);
  expect(depthRange(1600, 600, 18).inputRange).toEqual([1024, 1276]);
  expect(full.extrapolate).toBe('clamp');
});

it.each([14, 15, 17, 18])('keeps %i pt words at their original size or above the reading floor', size => {
  const { outputRange } = depthRange(400, 600, size);
  expect(outputRange[0] * size).toBeCloseTo(Math.min(size, 16));
  expect(outputRange[1]).toBe(1);
});

it('keeps short records and explicit reading states clear without remounting the list', async () => {
  const window = Dimensions.get('window');
  jest.spyOn(Dimensions, 'get').mockReturnValue({ ...window, fontScale: 1 });
  jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockResolvedValue(false);
  const scroll = new Animated.Value(0);
  const list = (remaining: number, clear = false) => (
    <RecordMist scroll={scroll} remaining={remaining} clear={clear}>
      <Text>Morning</Text>
    </RecordMist>
  );
  const view = render(list(300));
  const content = screen.getByText('Morning');
  await waitFor(() => expect(screen.getByTestId('record-mist', { includeHiddenElements: true }).props.pointerEvents).toBe('none'));
  view.rerender(list(300, true));
  expect(screen.queryByTestId('record-mist', { includeHiddenElements: true })).toBeNull();
  view.rerender(list(0));
  expect(screen.queryByTestId('record-mist', { includeHiddenElements: true })).toBeNull();
  expect(screen.getByText('Morning')).toBe(content);
});

it('leaves large system text sharp even in a long list', async () => {
  const window = Dimensions.get('window');
  jest.spyOn(Dimensions, 'get').mockReturnValue({ ...window, fontScale: 1.4 });
  jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockResolvedValue(false);
  await render(
    <RecordMist scroll={new Animated.Value(0)} remaining={800} clear={false}>
      <Text>Morning</Text>
    </RecordMist>
  );
  expect(screen.queryByTestId('record-mist', { includeHiddenElements: true })).toBeNull();
});
