/**
 * Deprecated compatibility shim.
 * New code should import from `syncAccessPolicy.ts`.
 */
import { getCachedHasSyncEntitlement } from './subscriptionState';
import { isSyncAccessBlocked } from './syncAccessPolicy';

/** @deprecated Legacy purchase cache only. AI checks the account on the server. */
export function isPremiumUser(): boolean {
  return getCachedHasSyncEntitlement();
}

/** @deprecated Use `isSyncAccessBlocked` from `syncAccessPolicy.ts`. */
export function isSyncBlockedByPaywall(): boolean {
  return isSyncAccessBlocked();
}
