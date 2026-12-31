/**
 * What this phone can do, and settings saying what Android lacks rather than offering it.
 */

import React from 'react';
import { Linking, NativeModules, ScrollView } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ThoughtContour } from '../ui/ThoughtEcho';
import { capabilitiesFor } from '../platform';
import { Settings, settingsCopy, type SettingsProps } from '../ui/Settings';
import { PRIVACY_POLICY_URL } from '../../monetization/legalLinks';

describe('capabilities', () => {
  it('leaves the iPhone exactly as it ships', () => {
    expect(capabilitiesFor('ios')).toEqual({
      deviceNoun: 'iphone',
      updateGate: true,
      voice: true,
      playback: true,
      homeWidget: true,
      iconChoice: true,
      syncSetup: true,
      shareKinds: 'a page or a selection',
      systemName: 'ios',
      privacyLine:
        'your Record starts on this phone. you choose when to sync, send a copy to a contact or ask AI about a thought.',
      voicePrivacyLine: expect.stringMatching(/Watch recordings.*sync includes text, never original audio/),
    });
  });

  it('claims nothing on Android that has no Android implementation', () => {
    const android = capabilitiesFor('android');
    expect(android).toMatchObject({
      deviceNoun: 'phone',
      updateGate: false,
      // modules/chinotto-voice: recording and playback are real on Android.
      voice: true,
      playback: true,
      homeWidget: false,
      iconChoice: false,
      syncSetup: false,
    });
    // No live Play Store listing exists, so there is nowhere an update notice could send
    // anybody. The Android share filter is text only, so no photos.
    expect(android.shareKinds).not.toMatch(/photo/);
  });

  it('describes on Android only what Android does', () => {
    const android = capabilitiesFor('android');
    const copy = [android.privacyLine, android.voicePrivacyLine ?? ''].join(' ');
    expect(copy).not.toMatch(/sync|own devices|apple|iphone|\bios\b|\bmac\b|desktop|widget|subscri|cloud|sign in/i);
    expect(android.privacyLine).toMatch(/stay on this phone/);
    // The voice rule, exactly: words only from a recogniser that can't reach the internet,
    // and otherwise the recording is kept without words.
    expect(android.voicePrivacyLine).toMatch(/on-device recogniser/);
    expect(android.voicePrivacyLine).toMatch(/can’t reach the internet/);
    expect(android.voicePrivacyLine).toMatch(/kept here without words/);
  });

  it('offers opt-in Android sync without changing voice privacy or store capabilities', () => {
    const local = capabilitiesFor('android');
    const pilot = capabilitiesFor('android', true);
    expect(pilot.syncSetup).toBe(true);
    expect(pilot.privacyLine).toMatch(/ask AI about a thought/);
    expect(pilot.voicePrivacyLine).toBe(local.voicePrivacyLine);
    expect(pilot.updateGate).toBe(false);
  });
});

describe('settings on android', () => {
  const props: SettingsProps = {
    page: 'root',
    onClose: jest.fn(),
    onBack: jest.fn(),
    syncLine: settingsCopy.sync({
      on: false,
      offline: false,
      pending: 0,
      error: false,
      otherDevice: null,
    }),
    syncVerb: 'set up',
    onOpenSync: jest.fn(),
    icon: 'dark',
    onPickIcon: jest.fn(),
    micLine: settingsCopy.microphone('ask'),
    micDenied: false,
    onOpenSystemSettings: jest.fn(),
    onSeeWidget: jest.fn(),
    analyticsOn: false,
    onToggleAnalytics: jest.fn(),
    privacyOpen: false,
    onTogglePrivacy: jest.fn(),
    hasAccount: false,
    onOpenDelete: jest.fn(),
    onOpenManifesto: jest.fn(),
    version: '2.0.0',
    updateLine: 'up to date',
    deleteArmed: false,
    onDeleteStep: jest.fn(),
    deleteBusy: false,
    deleteError: null,
  };

  it('hides what Android cannot do, without a row explaining it', () => {
    render(
      <Settings
        {...props}
        micLine={settingsCopy.microphone('ask', 'android')}
        updateLine={null}
        capabilities={capabilitiesFor('android')}
      />
    );
    fireEvent.press(screen.getByRole('button', { name: 'capture & sharing' }));
    fireEvent.press(screen.getByRole('button', { name: 'appearance' }));
    expect(screen.getByText('this phone')).toBeTruthy();
    expect(screen.queryByText('sync')).toBeNull();
    expect(screen.queryByText('set up ›')).toBeNull();
    expect(screen.queryByText('home screen icon')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Widgets, preview ›' })).toBeNull();
    expect(screen.queryByText(/apple|icloud|iphone|\bios\b|\bmac\b|subscri|cloud account/i)).toBeNull();
    expect(screen.getByText(/send a page or a selection to chinotto/)).toBeTruthy();
  });

  it('names Android where the system is the one asking, and says what voice does', () => {
    render(
      <Settings
        {...props}
        micLine={settingsCopy.microphone('ask', 'android')}
        updateLine={null}
        capabilities={capabilitiesFor('android')}
      />
    );
    fireEvent.press(screen.getByRole('button', { name: 'capture & sharing' }));
    fireEvent.press(screen.getByRole('button', { name: 'privacy & protection' }));
    expect(screen.getByText('microphone')).toBeTruthy();
    expect(
      screen.getByText(/not asked yet · android asks the first time you tap the circle/)
    ).toBeTruthy();
    expect(screen.getByText(capabilitiesFor('android').privacyLine)).toBeTruthy();
    expect(screen.getByText(capabilitiesFor('android').voicePrivacyLine!)).toBeTruthy();
    expect(screen.queryByText(/unless sync is on/)).toBeNull();
  });

  it.each([capabilitiesFor('ios'), capabilitiesFor('android'), capabilitiesFor('android', true)])(
    'keeps why chinotto independent of the store and account on $systemName (sync $syncSetup)',
    capabilities => {
      render(<Settings {...props} page="manifesto" capabilities={capabilities} />);
      expect(screen.getByRole('header', { name: 'thoughts take time.' })).toBeTruthy();
      expect(screen.getByText('Some thoughts arrive before we know what to do with them.')).toBeTruthy();
      expect(screen.getByText(/Sometimes a question\. Sometimes another person’s perspective\./)).toBeTruthy();
      expect(screen.getByText('Your Record grows with you.')).toBeTruthy();
      expect(screen.getByText('Some thoughts take years to finish.')).toBeTruthy();
      expect(screen.queryByText(/Chinotto Pro|Gemini|Ask with AI|sync|iPhone|Android|subscription|Your Record$/i)).toBeNull();
      fireEvent.press(screen.getByRole('button', { name: '‹ Settings' }));
      expect(props.onBack).toHaveBeenCalled();
    }
  );

  it('keeps the Android settings controls above the preloaded manifesto', () => {
    const onOpenSync = jest.fn();
    render(<Settings {...props} capabilities={capabilitiesFor('android', true)} onOpenSync={onOpenSync} />);
    // fireEvent alone does not model Android hit testing across native scroll views.
    const layers = screen.UNSAFE_getAllByType(ScrollView);
    expect(layers.at(-1)?.props.pointerEvents).not.toBe('none');
    fireEvent.press(screen.getByLabelText('sync, set up ›'));
    expect(onOpenSync).toHaveBeenCalledTimes(1);
  });

  it('keeps the first frame mounted without playing animation on Settings', () => {
    const view = render(<Settings {...props} page="root" />);
    const still = screen.UNSAFE_getByType(ThoughtContour);
    expect(still.props.reduced).toBe(true);
    expect(screen.queryByText('thoughts take time.')).toBeNull();
    view.rerender(<Settings {...props} page="manifesto" />);
    const contour = screen.UNSAFE_getByType(ThoughtContour);
    expect(contour).toBe(still);
    expect(contour.props.reduced).toBe(false);
    expect(contour.props.poster).toBeDefined();
    expect(contour.props.text).toBe('Some thoughts take years to finish.');
  });

  it('says nothing about updates where none are checked', () => {
    render(<Settings {...props} updateLine={null} capabilities={capabilitiesFor('android')} />);
    expect(screen.getByText('2.0.0')).toBeTruthy();
    expect(screen.queryByText(/up to date|store/)).toBeNull();
  });

  it('keeps every iOS capability in the quieter row design', () => {
    render(<Settings {...props} capabilities={capabilitiesFor('ios')} />);
    expect(screen.getByText('this iphone')).toBeTruthy();
    expect(screen.getByText('set up ›')).toBeTruthy();
    expect(screen.queryByText('home screen icon')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'appearance' }));
    expect(screen.getByText('home screen icon')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'capture & sharing' }));
    fireEvent.press(screen.getByRole('button', { name: 'privacy & protection' }));
    expect(screen.getByText('microphone')).toBeTruthy();
    expect(screen.getByText(/not asked yet · ios asks/)).toBeTruthy();
    expect(
      screen.getByText(
        'your Record starts on this phone. you choose when to sync, send a copy to a contact or ask AI about a thought.'
      )
    ).toBeTruthy();
    expect(screen.queryByText(/on-device recogniser/)).toBeNull();
    expect(screen.getByText('2.0.0 · up to date')).toBeTruthy();
    expect(
      screen.getByText(
        'share sheet · send a page or a selection to chinotto from any app. it lands dated now.'
      )
    ).toBeTruthy();
  });

  it.each([
    ['root', '‹ Record'], ['manifesto', '‹ Settings'], ['delete', '‹ Settings'],
    ['notifications', '‹ Settings'], ['scheduled', '‹ notifications'],
  ] as const)('names the destination of the back button on %s', (page, label) => {
    const onClose = jest.fn();
    const onBack = jest.fn();
    render(<Settings {...props} page={page} onClose={onClose} onBack={onBack} />);
    fireEvent.press(screen.getByRole('button', { name: label }));
    expect(page === 'root' ? onClose : onBack).toHaveBeenCalledTimes(1);
  });

  it('shows the Chinotto footer and maker credit without opening a section', () => {
    render(<Settings {...props} capabilities={capabilitiesFor('ios')} />);
    expect(screen.getByRole('button', { name: 'appearance' }).props.accessibilityState.expanded).toBe(false);
    expect(screen.getByText('AN INSTRUMENT BY')).toBeTruthy();
    expect(screen.getByText('PROBNAYA')).toBeTruthy();
    expect(screen.getByText(/INDEPENDENT COMPUTATIONAL\s+LABORATORY/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'why chinotto, read ›' }));
    expect(props.onOpenManifesto).toHaveBeenCalled();
  });

  it('keeps Quiet directly accessible while archive tools open in place', () => {
    const onExport = jest.fn();
    const onOpenQuietGuide = jest.fn();
    render(<Settings {...props} onExport={onExport} onOpenQuietGuide={onOpenQuietGuide}
      capabilities={capabilitiesFor('ios')} />);
    const archive = screen.getByRole('button', { name: 'backup & restore' });
    expect(archive.props.accessibilityState.expanded).toBe(false);
    expect(screen.queryByText('export the record')).toBeNull();
    fireEvent.press(screen.getByLabelText('Quiet Home Screen, guide ›'));
    expect(onOpenQuietGuide).toHaveBeenCalledTimes(1);
    fireEvent.press(archive);
    fireEvent.press(screen.getByLabelText('export the record, export ›'));
    expect(onExport).toHaveBeenCalledTimes(1);
    fireEvent.press(archive);
    expect(screen.queryByText('export the record')).toBeNull();
  });

  it('opens a compact interaction reference only when asked', () => {
    render(<Settings {...props} capabilities={capabilitiesFor('ios')} />);
    const reference = screen.getByLabelText('using chinotto reference');

    expect(reference.props.accessibilityState).toEqual({ expanded: false });
    expect(screen.queryByText('/ find')).toBeNull();

    fireEvent.press(reference);
    expect(reference.props.accessibilityState).toEqual({ expanded: true });
    expect(screen.getByText('/ find')).toBeTruthy();
    expect(screen.getByText(/hold and release to keep/)).toBeTruthy();
    expect(screen.getByText(/add a thought with its own date/)).toBeTruthy();
    expect(screen.getByText(/date and earlier wording stay/)).toBeTruthy();
    expect(screen.getByText(/type march 2024 or 2019/)).toBeTruthy();
    expect(screen.getByText(/pull down from the mark below the status bar/)).toBeTruthy();
    expect(screen.queryByText(/by meaning/)).toBeNull();

    fireEvent.press(reference);
    expect(reference.props.accessibilityState).toEqual({ expanded: false });
    expect(screen.queryByText('/ find')).toBeNull();
  });

  it.each([true, false])('shows legacy hidden apps only with a previous configuration (%s)', async (configured) => {
    const original = NativeModules.QuietAppsModule;
    const open = jest.fn().mockRejectedValueOnce(new Error('busy')).mockResolvedValue(undefined);
    NativeModules.QuietAppsModule = { previouslyConfigured: async () => configured, open };
    try {
      render(<Settings {...props} capabilities={capabilitiesFor('ios')} />);
      await act(async () => {});
      const name = 'hidden apps, manage ›';
      if (configured) {
        fireEvent.press(screen.getByLabelText(name));
        await screen.findByText('Couldn’t open hidden apps. Try again.');
        fireEvent.press(screen.getByLabelText(name));
        await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
        expect(open).toHaveBeenCalledTimes(2);
      } else {
        expect(screen.queryByLabelText(name)).toBeNull();
      }
    } finally {
      NativeModules.QuietAppsModule = original;
    }
  });

  it('makes the quiet rows full-size controls instead of inline text links', () => {
    const onOpenSync = jest.fn();
    const onSeeWidget = jest.fn();
    const onOpenQuietGuide = jest.fn();
    const onToggleAnalytics = jest.fn();
    render(
      <Settings
        {...props}
        onOpenSync={onOpenSync}
        onSeeWidget={onSeeWidget}
        onOpenQuietGuide={onOpenQuietGuide}
        onToggleAnalytics={onToggleAnalytics}
        capabilities={capabilitiesFor('ios')}
      />
    );

    fireEvent.press(screen.getByLabelText('sync, set up ›'));
    fireEvent.press(screen.getByRole('button', { name: 'Widgets, preview ›' }));
    fireEvent.press(screen.getByLabelText('Quiet Home Screen, guide ›'));
    fireEvent.press(screen.getByRole('button', { name: 'privacy & protection' }));
    fireEvent.press(screen.getByLabelText('anonymous usage, off ›'));

    expect(onOpenSync).toHaveBeenCalledTimes(1);
    expect(onSeeWidget).toHaveBeenCalledTimes(1);
    expect(onOpenQuietGuide).toHaveBeenCalledTimes(1);
    expect(onToggleAnalytics).toHaveBeenCalledTimes(1);
  });

  it('opens the public privacy policy without a sync account', () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      render(<Settings {...props} hasAccount={false} capabilities={capabilitiesFor('ios')} />);
      fireEvent.press(screen.getByRole('button', { name: 'privacy & protection' }));
      fireEvent.press(screen.getByRole('button', { name: 'privacy policy, open ›' }));
      expect(openURL).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
    } finally {
      openURL.mockRestore();
    }
  });
});
