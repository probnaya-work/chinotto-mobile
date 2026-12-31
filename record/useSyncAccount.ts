import { useCallback, useEffect, useRef, useState } from 'react';

import type { SyncProvider } from '../auth/mobileSyncIdentity';
/** What turning sync on needs from the platform, and nothing else. */
export type SyncAccountPorts = {
  /** Resolves `cancelled` when somebody backed out of the Apple sheet. */
  signInWithApple: () => Promise<'signed-in' | 'cancelled'>;
  signInWithGoogle?: () => Promise<'signed-in' | 'cancelled'>;
  offerBothProviders?: boolean;
  linkedProviders?: () => string[];
  linkProvider?: (provider: SyncProvider) => Promise<void>;
  /** The queue, the outboxes, the theme backfill and the access mirror — in that order. */
  afterSignIn: () => Promise<void>;
  mirrorAccess: (options?: { forceInactive?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
};

/** Where the sheet is in turning sync on. `idle` means it is not in the middle of anything. */
export type AccountPhase = 'idle' | 'sign-in' | 'connecting';

export type SyncAccountState = ReturnType<typeof useSyncAccount>;

export function useSyncAccount(ports: SyncAccountPorts, onEnabled: () => void) {
  const [phase, setPhase] = useState<AccountPhase>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [justEnabled, setJustEnabled] = useState(false);
  const alive = useRef(true);
  const identityPending = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);


  // Sync and contact invitations go straight to identity on both platforms.
  const begin = useCallback(async () => {
    setError(null);
    setJustEnabled(false);
    setPhase('sign-in');
  }, []);

  const leave = useCallback(() => {
    setPhase('idle');
    setError(null);
    if (!identityPending.current) setBusy(false);
    setJustEnabled(false);
  }, []);
  const continueWithProvider = useCallback(async (provider?: 'apple' | 'google') => {
    if (busy || identityPending.current) return;
    identityPending.current = true;
    setError(null);
    setBusy(true);
    setPhase('connecting');
    try {
      const signIn = provider === 'google' || (!provider && !ports.offerBothProviders)
        ? ports.signInWithGoogle ?? ports.signInWithApple
        : ports.signInWithApple;
      const outcome = await signIn();
      if (!alive.current) return;
      if (outcome === 'cancelled') {
        setPhase('sign-in');
        return;
      }
      // Everything that was waiting goes now, in the order the shipping app sends it.
      await ports.afterSignIn();
      if (!alive.current) return;
      setPhase('idle');
      setJustEnabled(true);
      onEnabled();
    } catch (err: unknown) {
      if (!alive.current) return;
      setPhase('sign-in');
      setError(err instanceof Error && err.message ? err.message : 'could not sign in · try again');
    } finally {
      identityPending.current = false;
      if (alive.current) setBusy(false);
    }
  }, [busy, ports, onEnabled]);

  const linkProvider = useCallback(async (provider: SyncProvider) => {
    if (busy || identityPending.current || !ports.linkProvider) return;
    identityPending.current = true;
    setLinkError(null);
    setBusy(true);
    try {
      await ports.linkProvider(provider);
    } catch (error) {
      if (alive.current) {
        setLinkError(error instanceof Error ? error.message : 'could not link this sign-in · try again');
      }
    } finally {
      identityPending.current = false;
      if (alive.current) setBusy(false);
    }
  }, [busy, ports]);

  const stop = useCallback(async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      // Told first, so the record is marked inactive while there is still an identity to
      // mark it with. Signing out first would leave it claiming to be active forever.
      await ports.mirrorAccess({ forceInactive: true });
      await ports.signOut();
      if (!alive.current) return;
      setJustEnabled(false);
      setPhase('idle');
    } catch (err: unknown) {
      if (!alive.current) return;
      setError(
        err instanceof Error && err.message ? err.message : 'could not stop syncing · try again'
      );
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [busy, ports]);

  return {
    phase,
    busy,
    error,
    justEnabled,

    begin,
    leave,
    continueWithSignIn: continueWithProvider,
    provider: ports.offerBothProviders ? 'both' as const
      : ports.signInWithGoogle ? 'google' as const : 'apple' as const,
    linkedProviders: ports.linkedProviders?.() ?? [],
    linkProvider: ports.linkProvider ? linkProvider : undefined,
    linkError,
    stop,
  };
}
