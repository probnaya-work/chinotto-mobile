import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Material } from '../model/material';
import { compactSpacing } from '../ui/CompactMomentTarget';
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

it('gives each compact thought half the visible gap as its focus position changes', () => {
  for (const [upper, lower] of [[0, 0], [-6, 0], [0, 6], [0, -6], [6, 0]]) {
    const upperBox = compactSpacing(7, { offset: upper, above: null, below: { offset: lower } });
    const lowerBox = compactSpacing(18, { offset: lower, above: { gap: 7, offset: upper }, below: null });
    expect(upperBox.bottom).toBe(lowerBox.top);
    expect(upperBox.bottom + lowerBox.top).toBe(7 + lower - upper);
    expect(upperBox.top + upperBox.bottom + lowerBox.top).toBe(7 + lower);
    expect(upperBox.top + upperBox.bottom + lowerBox.top + lowerBox.bottom).toBe(25);
  }
});

it('opens a compact thought from its padded button and keeps the band margin outside', () => {
  const tap = jest.fn();
  render(<MomentRow material={{ ...recording, method: 'typed', body: 'Rain' }}
    tier={4} gap={16} now={0} onTap={tap}
    compactNeighbours={{ offset: 0, above: { gap: 6, offset: 0 }, below: null }} />);
  const row = screen.getByRole('button', { name: 'Rain' });
  expect(row).toHaveStyle({ paddingTop: 3, paddingBottom: 0, marginBottom: 16 });
  fireEvent.press(row);
  expect(tap).toHaveBeenCalledTimes(1);
});

it.each([0, 3] as const)('shows who sent a copy inside the tappable thought at tier %s', tier => {
  const view = render(<MomentRow tier={tier} gap={4} now={0} onTap={jest.fn()}
    material={{ ...recording, method: 'typed', body: 'Rain again.', receivedFrom: 'Alex' }} />);
  expect(screen.getByText('from Alex')).toBeTruthy();
  view.rerender(<MomentRow tier={tier} gap={4} now={0} onTap={jest.fn()} material={recording} />);
  expect(screen.queryByText('from Alex')).toBeNull();
});
