import React from 'react';
import { StyleSheet } from 'react-native';
import { Marked } from '../ui/Marked';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Material } from '../model/material';
import { paletteFor } from '../ui/palette';
import { MomentRow } from '../ui/MomentRow';

const recording: Material = {
  id: 'voice', at: 0, body: '', method: 'voice', origin: 'mobile',
  correctedAt: null, previousBody: null, correctionCount: 0, removedAt: null,
  lineId: null, url: null, urlKey: null, sourceApp: null, selectedText: null,
  domain: null, title: null, enrichmentState: null, durationMs: 2300,
  audioMissing: false, transcriptState: 'failed',
};

it('keeps a failed transcript playable and replaces the status when words arrive', () => {
  const play = jest.fn();
  const props = { tier: 0 as const, gap: 18, now: 0, onTap: jest.fn(), onPlay: play };
  const view = render(<MomentRow {...props} material={recording} />);
  expect(screen.getByText('audio kept · no transcript')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('play 0:02'));
  expect(play).toHaveBeenCalledTimes(1);
  view.rerender(<MomentRow {...props} material={{ ...recording, body: 'Words from the walk.', transcriptState: 'ok' }} />);
  expect(screen.queryByText('audio kept · no transcript')).toBeNull();
  expect(screen.getByText('Words from the walk.')).toBeTruthy();
});

it('does not promise retained audio when the file is missing or incomplete', () => {
  const props = { tier: 0 as const, gap: 18, now: 0, onTap: jest.fn() };
  const view = render(<MomentRow {...props} material={{ ...recording, audioMissing: true }} />);
  expect(screen.getByText('audio missing · no transcript')).toBeTruthy();
  expect(screen.queryByLabelText('play 0:02')).toBeNull();
  view.rerender(<MomentRow {...props} material={{ ...recording, audioIncomplete: true }} />);
  expect(screen.getByText('partial audio kept · no transcript')).toBeTruthy();
});

it.each([0, 4] as const)('keeps the tier %s button stationary when its text moves', tier => {
  const tap = jest.fn();
  const thought = { ...recording, method: 'typed' as const, body: 'Rain' };
  const row = (offset: number) => (
    <MomentRow material={thought} tier={tier} gap={14} now={0} onTap={tap} focusOffset={offset} />
  );
  const view = render(row(-2));
  const button = () => screen.getByRole('button', { name: 'Rain' });
  const originalStyle = button().props.style;
  view.rerender(row(2));
  expect(button().props.style).toEqual(originalStyle);
  if (tier === 4) expect(button()).toHaveStyle({ marginBottom: 8 });
  fireEvent.press(button());
  expect(tap).toHaveBeenCalledTimes(1);
});

it.each([0, 3] as const)('shows who sent a copy inside the tappable thought at tier %s', tier => {
  const view = render(<MomentRow tier={tier} gap={4} now={0} onTap={jest.fn()}
    material={{ ...recording, method: 'typed', body: 'Rain again.', receivedFrom: 'Alex' }} />);
  expect(screen.getByText('from Alex')).toBeTruthy();
  view.rerender(<MomentRow tier={tier} gap={4} now={0} onTap={jest.fn()} material={recording} />);
  expect(screen.queryByText('from Alex')).toBeNull();
});

it.each([0, 1, 2, 3, 4] as const)('gives a single-line thought its own 44-point iPhone tap target at tier %s', tier => {
  const tap = jest.fn();
  render(<MomentRow material={{ ...recording, method: 'typed', body: 'A short thought' }}
    tier={tier} gap={6} now={0} onTap={tap} />);
  const button = screen.getByRole('button', { name: 'A short thought' });
  expect(button).toHaveStyle({ minHeight: 44 });
  fireEvent.press(button);
  expect(tap).toHaveBeenCalledTimes(1);
});

it('releases the accent when a just-saved thought leaves focus, even with reduced motion', () => {
  const palette = paletteFor('dark');
  const props = { tier: 0 as const, gap: 14, now: 0, onTap: jest.fn(), reducedMotion: true,
    material: { ...recording, method: 'typed' as const, body: 'Coffee' } };
  const view = render(<MomentRow {...props} justSaved focused />);
  // Marked nests the word runs inside the styled paragraph.
  const color = () => StyleSheet.flatten(screen.UNSAFE_getByType(Marked).props.style).color;
  expect(color()).toBe(palette.focused[0]);
  view.rerender(<MomentRow {...props} justSaved />);
  expect(color()).toBe(palette.ink.far);
  view.rerender(<MomentRow {...props} selected />);
  expect(color()).toBe(palette.focused[0]);
});
