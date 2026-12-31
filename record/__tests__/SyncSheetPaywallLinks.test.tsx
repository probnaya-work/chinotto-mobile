import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { SyncSheet, type SyncSheetProps } from '../ui/SyncSheet';

jest.mock('expo-apple-authentication', () => {
  const { Pressable } = jest.requireActual('react-native');
  return {
    AppleAuthenticationButton: ({ onPress }: { onPress: () => void }) => (
      <Pressable accessibilityRole="button" accessibilityLabel="Continue with Apple" onPress={onPress} />
    ),
    AppleAuthenticationButtonStyle: { BLACK: 0, WHITE: 1 },
    AppleAuthenticationButtonType: { CONTINUE: 1 },
  };
});

function baseProps(overrides: Partial<SyncSheetProps> = {}): SyncSheetProps {
  return {
    state: 'off',
    offline: false,
    pending: 0,
    onClose: jest.fn(),
    errorMessage: null,
    onContinueWithSignIn: jest.fn(),
    connectingLine: '',
    devices: [],
    deviceNoun: 'iphone',
    deviceListReady: false,
    justEnabled: false,
    linkCopyLabel: '',
    onCopyLink: jest.fn(),
    confirming: null,
    confirmingDeviceName: null,
    onAskRemoveDevice: jest.fn(),
    onRemoveDevice: jest.fn(),
    onAskStop: jest.fn(),
    onStop: jest.fn(),
    onCancelConfirm: jest.fn(),
    conflict: null,
    onKeepWording: jest.fn(),
    onSettleConflict: jest.fn(),
    onSignInAgain: jest.fn(),
    errorWhen: '',
    ...overrides,
  };
}

it('shows sign-in immediately even on the first frame of the free sync sheet', () => {
  render(<SyncSheet {...baseProps({ provider: 'both' })} />);
  expect(screen.getByText(/sync and sharing are free/)).toBeTruthy();
  expect(screen.queryByText(/restore a purchase/)).toBeNull();
});

it('keeps the Apple sign-in error visible beside the retry button', () => {
  const errorMessage = 'sync isn’t available in this build · try updating Chinotto';
  const props = baseProps({ state: 'sign-in', errorMessage });
  render(<SyncSheet {...props} />);

  expect(screen.getByRole('alert')).toHaveTextContent(errorMessage);
  fireEvent.press(screen.getByRole('button', { name: 'continue with apple' }));
  expect(props.onContinueWithSignIn).toHaveBeenCalledTimes(1);
});

it('sends each sign-in button to its own provider', () => {
  const props = baseProps({ state: 'sign-in', provider: 'both' });
  render(<SyncSheet {...props} />);

  fireEvent.press(screen.getByRole('button', { name: 'Continue with Apple' }));
  fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));

  expect(props.onContinueWithSignIn).toHaveBeenNthCalledWith(1, 'apple');
  expect(props.onContinueWithSignIn).toHaveBeenNthCalledWith(2, 'google');
});

it('offers only Google when Apple sign-in is unavailable', () => {
  render(<SyncSheet {...baseProps({ state: 'sign-in', provider: 'google' })} />);

  expect(screen.queryByRole('button', { name: /apple/i })).toBeNull();
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
});

it('labels the current iPhone and only offers to remove the older registration', () => {
  const props = baseProps({
    state: 'on',
    deviceListReady: true,
    devices: [
      { id: 'current', name: 'iPhone', lastSeen: 'now', isThisDevice: true },
      { id: 'older', name: 'iPhone', lastSeen: 'last seen yesterday', isThisDevice: false },
    ],
  });
  render(<SyncSheet {...props} />);

  expect(screen.getByText('this iphone')).toBeTruthy();
  expect(screen.getByText('last seen yesterday')).toBeTruthy();
  fireEvent.press(screen.getByText('remove'));
  expect(props.onAskRemoveDevice).toHaveBeenCalledWith('older');
});

it('shows a connected Windows device without inviting the user to set up a Mac', () => {
  render(<SyncSheet {...baseProps({
    state: 'on',
    provider: 'both',
    justEnabled: true,
    deviceListReady: true,
    devices: [
      { id: 'phone', name: 'iPhone', lastSeen: 'now', isThisDevice: true },
      { id: 'windows', name: 'Windows PC', lastSeen: 'now', isThisDevice: false },
    ],
  })} />);

  expect(screen.getByText('sync is on.')).toBeTruthy();
  expect(screen.getByText('Windows PC')).toBeTruthy();
  expect(screen.queryByText(/on another device|now the mac/i)).toBeNull();
});

it('shows platform-neutral setup help after the device list confirms there are no other devices', () => {
  const props = baseProps({ state: 'on', provider: 'google', justEnabled: true });
  const { rerender } = render(<SyncSheet {...props} />);

  expect(screen.queryByText(/on another device/)).toBeNull();
  rerender(<SyncSheet {...props} deviceListReady />);
  expect(screen.getByText(/on another device.*same sign-in/)).toBeTruthy();
});

it('shows pending uploads on the connected device screen', () => {
  const pendingWarning = 'some history or links could not be sent · kept here; sync will retry';
  render(<SyncSheet {...baseProps({ state: 'on', pending: 1, pendingWarning })} />);

  expect(screen.getByText('1 thought is waiting to sync.')).toBeTruthy();
  expect(screen.getByText(pendingWarning)).toBeTruthy();
});

it('separates older registrations without merging recent phones or revoking anything', () => {
  const now=Date.now();
  const props=baseProps({state:'on', deviceListReady:true, devices:[
    {id:'self',name:'iPhone 15',lastSeen:'now',lastSeenAt:now,isThisDevice:true},
    {id:'other',name:'iPhone 15',lastSeen:'a moment ago',lastSeenAt:now-30000,isThisDevice:false},
    {id:'old',name:'iPhone',lastSeen:'last week',lastSeenAt:now-7*86400000,isThisDevice:false},
    {id:'older',name:'Windows',lastSeen:'last month',lastSeenAt:now-31*86400000,isThisDevice:false},
  ]});
  render(<SyncSheet {...props}/>);
  expect(screen.getByText('a moment ago')).toBeTruthy();
  expect(screen.queryByText('last week')).toBeNull();
  fireEvent.press(screen.getByText('earlier installations · 2 ↓'));
  expect(screen.getByText('last week')).toBeTruthy();
  expect(screen.getByText('last month')).toBeTruthy();
  expect(props.onRemoveDevice).not.toHaveBeenCalled();
});
