import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Material } from '../model/material';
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

it.each([0, 3] as const)('shows who sent a copy inside the tappable thought at tier %s', tier => {
  const view = render(<MomentRow tier={tier} gap={4} now={0} onTap={jest.fn()}
    material={{ ...recording, method: 'typed', body: 'Rain again.', receivedFrom: 'Alex' }} />);
  expect(screen.getByText('from Alex')).toBeTruthy();
  view.rerender(<MomentRow tier={tier} gap={4} now={0} onTap={jest.fn()} material={recording} />);
  expect(screen.queryByText('from Alex')).toBeNull();
});

it('opens a short thought from its full-height compact row', () => {
  const onTap = jest.fn();
  render(<MomentRow material={{ ...recording, method: 'typed', body: 'Rain' }}
    tier={4} gap={6} now={0} onTap={onTap} />);
  const row = screen.getByRole('button', { name: 'Rain' });
  expect(row).toHaveStyle({ minHeight: 48 });
  fireEvent.press(row);
  expect(onTap).toHaveBeenCalledTimes(1);
});

it('accepts a continuation from its own button without opening the thought', () => {
  const onTap = jest.fn();
  const onAccept = jest.fn();
  render(<MomentRow material={{ ...recording, method: 'typed', body: 'Rain' }}
    tier={0} gap={18} now={0} onTap={onTap} justSaved continuationOffer={{ text: 'Today' }}
    onAcceptContinuation={onAccept} />);
  const yes = screen.getByRole('button', { name: 'yes' });
  expect(yes).toHaveStyle({ minHeight: 48, minWidth: 48 });
  fireEvent.press(yes);
  expect(onAccept).toHaveBeenCalledTimes(1);
  expect(onTap).not.toHaveBeenCalled();
});
