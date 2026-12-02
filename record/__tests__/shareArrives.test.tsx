/**
 * Every share was lost, and an empty list is why.
 *
 * `useIncomingShare` holds `[]` from the moment it mounts — that is what it has before
 * anything has been shared. The intake took the empty list for a share, found nothing in
 * it, and said it had been handled. Marked handled once at launch, the flag never came
 * back down, and everything shared afterwards was gated away before it reached the surface.
 *
 * So: nothing arrived is not something to handle.
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Linking, type AppStateStatus } from 'react-native';

import { openTestDb } from '../__testsupport__/nodeSqliteDb';
import { migrate } from '../migrate';
import { ChinottoApp } from '../ChinottoApp';
import { createPrivacy } from '../privacy';
import { testAppServices } from '../__testsupport__/appServices';
import type { SharePayloadLike } from '../share';

const A_LINK: SharePayloadLike[] = [
  { shareType: 'url', contentType: 'website', value: 'https://example.com/' },
];

describe('a share arriving at a running app', () => {
  it('imports a confirmed share at launch, opens the thought and returns to its exact source', async () => {
    const db = openTestDb();
    await migrate(db);
    const url = 'https://example.com/conversation/42?ref=share#answer-2';
    const delivery = {
      id: '84c9d3dc-c0e5-4db4-b9ff-f3ac745702ff',
      capturedAtMs: Date.now(),
      url,
      title: 'The conversation',
      texts: ['Keep this.'],
      note: 'for the next review',
    };
    const shareInbox = {
      pending: jest.fn().mockResolvedValueOnce([delivery]).mockResolvedValue([]),
      complete: jest.fn(async () => {}),
    };
    const appState = AppState.currentState;
    AppState.currentState = 'active';
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const view = render(<ChinottoApp services={{ ...testAppServices(db, null, jest.fn()), shareInbox }} />);
    try {
      await waitFor(() => expect(shareInbox.complete).toHaveBeenCalledWith(delivery.id), { timeout: 3000 });
      await waitFor(() => expect(screen.getByText('for the next review')).toBeTruthy());
      await act(async () => { fireEvent.press(screen.getByText('for the next review')); });
      await act(async () => { fireEvent.press(screen.getByText('for the next review')); });
      await waitFor(() => expect(screen.getByText('“Keep this.”')).toBeTruthy());
      fireEvent.press(screen.getByRole('link', { name: 'open source · The conversation' }));
      expect(open).toHaveBeenCalledWith(url);
    } finally { view.unmount(); open.mockRestore(); AppState.currentState = appState; db.close(); }
  });

  it('imports on foreground without exposing the shared text until the Record unlocks', async () => {
    const db = openTestDb();
    await migrate(db);
    let access = { enabled: true, locked: true, epoch: 1 };
    const privacy = createPrivacy({
      state: async () => access,
      authenticate: async () => ({ success: true }),
      complete: async () => { access = { ...access, locked: false, epoch: 2 }; return access; },
      rendered: async () => {},
    });
    const delivery = {
      id: '84c9d3dc-c0e5-4db4-b9ff-f3ac745702ff',
      capturedAtMs: Date.now(),
      texts: ['a private shared fragment'],
    };
    const shareInbox = {
      pending: jest.fn().mockResolvedValueOnce([delivery]).mockResolvedValue([]),
      complete: jest.fn(async () => {}),
    };
    const listeners: ((state: AppStateStatus) => void)[] = [];
    const addEventListener = AppState.addEventListener;
    AppState.addEventListener = (type, listener) => {
      if (type === 'change') listeners.push(listener as (state: AppStateStatus) => void);
      return { remove() {} };
    };
    const view = render(<ChinottoApp services={{ ...testAppServices(db, null, jest.fn()), shareInbox, privacy }} />);
    try {
      await act(async () => { listeners.forEach((listener) => listener('active')); });
      expect(shareInbox.complete).toHaveBeenCalledWith(delivery.id);
      expect(screen.queryByText(delivery.texts[0])).toBeNull();
      await act(async () => { await privacy.request('unlock'); });
      await waitFor(() => expect(screen.getByText(delivery.texts[0])).toBeTruthy());
    } finally { view.unmount(); AppState.addEventListener = addEventListener; db.close(); }
  });

  it('is not spent by the empty list the app starts with', async () => {
    const db = openTestDb();
    await migrate(db);
    const handled = jest.fn();

    // Launch: the hook has read the store and found nothing in it.
    const view = render(<ChinottoApp services={testAppServices(db, [], handled)} />);
    await act(async () => {
      await Promise.resolve();
    });

    // Nothing was shared, so nothing was handled. Saying otherwise is what spent the flag.
    expect(handled).not.toHaveBeenCalled();
    expect(screen.queryByPlaceholderText('a word about it, or not')).toBeNull();

    // Then somebody shares a link into the running app.
    await act(async () => {
      view.rerender(<ChinottoApp services={testAppServices(db, A_LINK, handled)} />);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByPlaceholderText('a word about it, or not')).toBeTruthy();
      expect(screen.getAllByText('example.com').length).toBeGreaterThan(0);
    });
    expect(handled).toHaveBeenCalled();
    db.close();
  });

  it('is taken once, not on every render', async () => {
    const db = openTestDb();
    await migrate(db);
    const handled = jest.fn();

    const view = render(<ChinottoApp services={testAppServices(db, A_LINK, handled)} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(handled).toHaveBeenCalledTimes(1);

    // The real `services` is a new object on every render. The share must not be taken
    // again because of that — it is the payload that is new or not, never the wrapper.
    await act(async () => {
      view.rerender(<ChinottoApp services={testAppServices(db, null, handled)} />);
      await Promise.resolve();
    });
    expect(handled).toHaveBeenCalledTimes(1);
    db.close();
  });
});
