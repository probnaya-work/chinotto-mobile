import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useSyncSurface, type SyncPorts } from '../useSyncSurface';
import type { RecordBridge } from '../bridge';
import type { RemoteDevice } from '../devices';

it('shows a pending history send honestly and clears it after a successful retry', async () => {
  let failed = 1;
  const ports: SyncPorts = {
    configured: () => true, currentUserId: () => 'user', blockedByPaywall: () => false,
    online: () => true, pendingCount: async () => failed, failedCount: async () => failed,
    devices: async () => null, thisDeviceId: () => null,
    signInExpired: () => false, signInExpiredWhen: () => null,
  };
  const bridge = { openConflicts: async () => [] } as unknown as RecordBridge;
  const { result } = renderHook(() => useSyncSurface(ports, bridge));
  await waitFor(() => expect(result.current.pendingError).toContain('kept here'));
  expect(result.current.notice?.text).toContain('still on this phone');
  failed = 0;
  await act(async () => { await result.current.refresh(); });
  expect(result.current.pendingError).toBeNull();
  expect(result.current.notice).toBeNull();
});

it('waits for the current iPhone before showing older registrations and their remove controls', async () => {
  const clock = new Date(2026, 11, 7, 0, 50).getTime();
  const old = { id: 'old', name: 'iPhone', lastSeenAt: clock - 24 * 3600e3, revokedAt: null };
  let rows: RemoteDevice[] = [old];
  const devices = jest.fn(async () => rows);
  const ports: SyncPorts = {
    configured: () => true, currentUserId: () => 'user', blockedByPaywall: () => false,
    online: () => true, pendingCount: async () => 0, devices, thisDeviceId: () => 'current',
    signInExpired: () => false, signInExpiredWhen: () => null,
  };
  const bridge = { openConflicts: async () => [] } as unknown as RecordBridge;
  const { result } = renderHook(() => useSyncSurface(ports, bridge, () => clock));
  await waitFor(() => expect(devices).toHaveBeenCalled());
  expect(result.current.deviceListReady).toBe(false);
  expect(result.current.devices).toEqual([]);
  expect(result.current.otherDeviceName).toBeNull();
  act(() => result.current.askRemoveDevice('old'));
  expect(result.current.confirming).toBeNull();

  rows = [old, { id: 'current', name: 'iPhone', lastSeenAt: clock, revokedAt: null }];
  await act(async () => { await result.current.refresh(); });
  expect(result.current.deviceListReady).toBe(true);
  expect(result.current.devices).toEqual([
    { id: 'current', name: 'iPhone', lastSeenAt: clock, lastSeen: 'now', isThisDevice: true },
    { id: 'old', name: 'iPhone', lastSeenAt: old.lastSeenAt, lastSeen: 'last seen yesterday', isThisDevice: false },
  ]);
  act(() => result.current.askRemoveDevice('current'));
  expect(result.current.confirming).toBeNull();
  act(() => result.current.askRemoveDevice('old'));
  expect(result.current.confirmingDeviceName).toBe('iPhone');
});
