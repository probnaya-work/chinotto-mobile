import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { setStringAsync } from 'expo-clipboard';
import { chinottoContour, ThoughtContour } from '../ui/ThoughtEcho';
import { InvitationReady } from '../ui/InvitationReady';

jest.mock('../ui/Edge', () => ({ useReducedMotion: () => true }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const props = {
  link: 'https://getchinotto.app/invite#test-only', name: 'Alex',
  status: '', busy: false, share: jest.fn(), revoke: jest.fn(),
};

it('uses the Chinotto contour with its still frame when motion is reduced', () => {
  render(<InvitationReady {...props} />);
  const figure = screen.UNSAFE_getByType(ThoughtContour);
  expect(figure.props).toMatchObject({ ...chinottoContour, reduced: true });
});

it('shows who the invitation is from and shares or copies only on request', async () => {
  render(<InvitationReady {...props} />);
  expect(screen.getByText('from Alex')).toBeTruthy();
  expect(screen.queryByText(props.link)).toBeNull();
  expect(props.share).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Copy link'));
  expect(await screen.findByText('Link copied')).toBeTruthy();
  expect(setStringAsync).toHaveBeenCalledWith(props.link);
  expect(props.share).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Share invitation link'));
  expect(props.share).toHaveBeenCalledTimes(1);
});

it('keeps a working invitation until revocation is confirmed', () => {
  render(<InvitationReady {...props} />);
  fireEvent.press(screen.getByText('Revoke link'));
  fireEvent.press(screen.getByText('Keep link'));
  expect(props.revoke).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Revoke link'));
  fireEvent.press(screen.getByText('Revoke invitation'));
  expect(props.revoke).toHaveBeenCalledTimes(1);
});

it('never claims success when the clipboard is unavailable', async () => {
  jest.mocked(setStringAsync).mockResolvedValueOnce(false);
  render(<InvitationReady {...props} />);
  fireEvent.press(screen.getByText('Copy link'));
  expect(await screen.findByText(/Couldn’t copy/)).toBeTruthy();
  expect(screen.queryByText('Link copied')).toBeNull();
});
