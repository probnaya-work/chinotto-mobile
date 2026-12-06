import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Appearance, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';

import { ChinottoApp } from '../ChinottoApp';
import { testAppServices } from '../__testsupport__/appServices';
import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { getMeta, migrate, RETURN_INTRO_META_KEY } from '../migrate';
import { AppearanceProvider, useRecordAppearance } from '../ui/appearance';
import { ReturnIntro } from '../ui/return-intro';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

function introButton() {
  return screen.queryByRole('button', { name: 'come forward to today' });
}

describe('first-launch Return', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each(['dark', 'light'] as const)('shows both beats with the stored %s appearance', async (choice) => {
    jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    await AsyncStorage.setItem('chinotto.record.appearance', JSON.stringify({ choice, contrast: false }));
    const close = jest.fn();
    function ThemedIntro() {
      const { choice: active } = useRecordAppearance();
      return active === choice ? <ReturnIntro onClose={close} /> : null;
    }
    const app = render(<AppearanceProvider><ThemedIntro /></AppearanceProvider>);
    try {
      await waitFor(() => expect(Appearance.setColorScheme).toHaveBeenLastCalledWith(choice));
      fireEvent.press(await screen.findByRole('button', { name: 'come forward to today' }));
      expect(screen.getByText('back from 18 nov', { exact: false })).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: 'open my Record' }));
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      app.unmount();
      await AsyncStorage.removeItem('chinotto.record.appearance');
    }
  });

  it('reveals the example, then opens capture without saving sample thoughts', async () => {
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const app = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.returnIntroPending }} />);
    try {
      fireEvent.press(await screen.findByRole('button', { name: 'come forward to today' }));
      expect(screen.getByText('back from 18 nov', { exact: false })).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: 'open my Record' }));
      expect(introButton()).toBeNull();
      expect(screen.getByLabelText('capture')).toBeTruthy();
      await waitFor(async () => expect(await getMeta(db, RETURN_INTRO_META_KEY)).toBe('finished'));
      expect(await db.getFirstAsync('SELECT body FROM fragments LIMIT 1')).toBeNull();
    } finally { app.unmount(); db.close(); }
  });

  it('skips to capture and does not return on a second launch', async () => {
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const first = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.returnIntroPending }} />);
    fireEvent.press(await screen.findByRole('button', { name: 'Skip introduction' }));
    expect(screen.getByLabelText('capture')).toBeTruthy();
    await waitFor(async () => expect(await getMeta(db, RETURN_INTRO_META_KEY)).toBe('finished'));
    first.unmount();

    const nextBoot = await migrate(db);
    const second = render(<ChinottoApp services={{ ...services, firstLaunchIntro: nextBoot.returnIntroPending }} />);
    try {
      await screen.findByLabelText('capture');
      expect(introButton()).toBeNull();
    } finally { second.unmount(); db.close(); }
  });

  it('hands off the splash to the intro even when iOS is slow to report an initial URL', async () => {
    let resolveURL: (url: string | null) => void = () => {};
    jest.spyOn(Linking, 'getInitialURL').mockReturnValue(new Promise((resolve) => { resolveURL = resolve; }));
    jest.mocked(SplashScreen.hideAsync).mockClear();
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const app = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.returnIntroPending }} />);
    try {
      expect(introButton()).toBeNull();
      expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
      await screen.findByRole('button', { name: 'come forward to today' }, { timeout: 2000 });
      await waitFor(() => expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1));
      await act(async () => resolveURL(null));
      expect(introButton()).toBeTruthy();
    } finally { app.unmount(); db.close(); }
  });

  it('keeps the intro pending if the app closes before a choice', async () => {
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const first = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.returnIntroPending }} />);
    await screen.findByRole('button', { name: 'come forward to today' });
    first.unmount();
    const nextBoot = await migrate(db);
    expect(nextBoot.freshInstall).toBe(false);
    const second = render(<ChinottoApp services={{ ...services, firstLaunchIntro: nextBoot.returnIntroPending }} />);
    try {
      await screen.findByRole('button', { name: 'come forward to today' });
    } finally { second.unmount(); db.close(); }
  });

  it('honors a first-launch capture link and a first-launch share', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('chinotto://capture');
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const linked = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.returnIntroPending }} />);
    await screen.findByLabelText('capture');
    expect(introButton()).toBeNull();
    linked.unmount();

    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
    const share = [{ shareType: 'url', contentType: 'website', value: 'https://example.com/' }] as const;
    const shared = render(<ChinottoApp services={{ ...services, incomingShare: [...share], firstLaunchIntro: true }} />);
    try {
      await screen.findByPlaceholderText('a word about it, or not');
      expect(introButton()).toBeNull();
      fireEvent.press(screen.getByText('not now'));
      expect(introButton()).toBeNull();
    } finally { shared.unmount(); db.close(); }
  });
});
