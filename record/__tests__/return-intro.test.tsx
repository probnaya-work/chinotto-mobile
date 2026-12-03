import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { ChinottoApp } from '../ChinottoApp';
import { testAppServices } from '../__testsupport__/appServices';
import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

function introButton() {
  return screen.queryByRole('button', { name: 'come forward to today' });
}

describe('first-launch Return', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reveals the example, then opens capture without saving sample thoughts', async () => {
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const app = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.freshInstall }} />);
    try {
      fireEvent.press(await screen.findByRole('button', { name: 'come forward to today' }));
      expect(screen.getByText('back from 18 nov', { exact: false })).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: 'open my Record' }));
      expect(introButton()).toBeNull();
      expect(screen.getByLabelText('capture')).toBeTruthy();
      expect(await db.getFirstAsync('SELECT body FROM fragments LIMIT 1')).toBeNull();
    } finally { app.unmount(); db.close(); }
  });

  it('skips to capture and does not return on a second launch', async () => {
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const first = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.freshInstall }} />);
    fireEvent.press(await screen.findByRole('button', { name: 'Skip introduction' }));
    expect(screen.getByLabelText('capture')).toBeTruthy();
    first.unmount();

    const nextBoot = await migrate(db);
    const second = render(<ChinottoApp services={{ ...services, firstLaunchIntro: nextBoot.freshInstall }} />);
    try {
      await screen.findByLabelText('capture');
      expect(introButton()).toBeNull();
    } finally { second.unmount(); db.close(); }
  });

  it('honors a first-launch capture link and a first-launch share', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('chinotto://capture');
    const db = openTestDb();
    const boot = await migrate(db);
    const services = testAppServices(db, null, jest.fn());
    const linked = render(<ChinottoApp services={{ ...services, firstLaunchIntro: boot.freshInstall }} />);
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
