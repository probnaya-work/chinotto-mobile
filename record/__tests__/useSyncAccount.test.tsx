import { act, renderHook } from '@testing-library/react-native';

import { useSyncAccount, type SyncAccountPorts } from '../useSyncAccount';
function ports(over: Partial<SyncAccountPorts> = {}) {
  const order: string[] = [];
  const base: SyncAccountPorts = {
    signInWithApple: async () => {
      order.push('signIn');
      return 'signed-in';
    },
    afterSignIn: async () => {
      order.push('afterSignIn');
    },
    mirrorAccess: async () => {
      order.push('mirror');
    },
    signOut: async () => {
      order.push('signOut');
    },
    ...over,
  };
  return { ports: base, order };
}

const mount = (p: SyncAccountPorts, onEnabled = jest.fn()) =>
  renderHook(() => useSyncAccount(p, onEnabled));

describe('signing in', () => {
  it('starts free sync without any purchase or subscription lookup', async () => {
    const { result } = mount(ports().ports);
    await act(async () => { await result.current.begin(); });
    expect(result.current.phase).toBe('sign-in');
  });

  it('sends everything that was waiting, in order, and only then says it is on', async () => {
    const onEnabled = jest.fn();
    const { ports: p, order } = ports();
    const { result } = mount(p, onEnabled);

    await act(async () => {
      await result.current.continueWithSignIn();
    });

    expect(order).toEqual(['signIn', 'afterSignIn']);
    expect(result.current.phase).toBe('idle');
    expect(result.current.justEnabled).toBe(true);
    expect(onEnabled).toHaveBeenCalledTimes(1);
  });

  it('says nothing at all when somebody backs out of apple', async () => {
    const onEnabled = jest.fn();
    const { ports: p } = ports({ signInWithApple: async () => 'cancelled' });
    const { result } = mount(p, onEnabled);

    await act(async () => {
      await result.current.continueWithSignIn();
    });

    expect(result.current.phase).toBe('sign-in');
    expect(result.current.error).toBeNull();
    expect(result.current.justEnabled).toBe(false);
    expect(onEnabled).not.toHaveBeenCalled();
  });

  it('does not claim sync is on when signing in threw', async () => {
    const onEnabled = jest.fn();
    const { ports: p } = ports({
      signInWithApple: async () => {
        throw new Error('apple said no');
      },
    });
    const { result } = mount(p, onEnabled);

    await act(async () => {
      await result.current.continueWithSignIn();
    });

    expect(result.current.phase).toBe('sign-in');
    expect(result.current.error).toBe('apple said no');
    expect(onEnabled).not.toHaveBeenCalled();
  });
});

describe('stopping', () => {
  it('marks the record inactive before there is no identity left to mark it with', async () => {
    const { ports: p, order } = ports();
    const { result } = mount(p);

    await act(async () => {
      await result.current.stop();
    });

    expect(order).toEqual(['mirror', 'signOut']);
    expect(result.current.error).toBeNull();
  });

  it('does not sign out when the record could not be told', async () => {
    const { ports: p, order } = ports({
      mirrorAccess: async () => {
        throw new Error('no network');
      },
    });
    const { result } = mount(p);

    await act(async () => {
      await result.current.stop();
    });

    expect(order).not.toContain('signOut');
    expect(result.current.error).toBe('no network');
  });
});
test('uses Google instead of Apple when the Android sign-in port is present', async () => {
  const signInWithGoogle = jest.fn(async () => 'signed-in' as const);
  const signInWithApple = jest.fn(async () => 'cancelled' as const);
  const { ports: p } = ports({ signInWithGoogle, signInWithApple });
  const { result } = renderHook(() => useSyncAccount(p, jest.fn()));

  await act(async () => { await result.current.continueWithSignIn(); });

  expect(result.current.provider).toBe('google');
  expect(result.current.justEnabled).toBe(true);
  expect(signInWithGoogle).toHaveBeenCalledTimes(1);
  expect(signInWithApple).not.toHaveBeenCalled();
});

test('offers both providers on iPhone and opens the Record with the chosen provider', async () => {
  const signInWithGoogle = jest.fn(async () => 'signed-in' as const);
  const signInWithApple = jest.fn(async () => 'signed-in' as const);
  const { ports: p } = ports({ offerBothProviders: true, signInWithGoogle, signInWithApple });
  const { result } = renderHook(() => useSyncAccount(p, jest.fn()));

  expect(result.current.provider).toBe('both');
  await act(async () => { await result.current.continueWithSignIn('google'); });

  expect(result.current.justEnabled).toBe(true);
  expect(signInWithGoogle).toHaveBeenCalledTimes(1);
  expect(signInWithApple).not.toHaveBeenCalled();
});
