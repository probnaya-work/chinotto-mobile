import { canOfferPro } from '../src/services/purchases/proAvailability';
import type { ChinottoPackageKind } from '../src/services/purchases/constants';
import type { ChinottoPaywallPackage } from '../src/services/purchases/offerings';
import { getOrInitAuth } from '../sync/firebaseAuth';
import { proCustomer } from './askThought';

export const canBuyPro = canOfferPro;

export async function loadAiPlans() {
  if (!canBuyPro()) return [];
  const { loadCurrentChinottoOffering } = require('../src/services/purchases/offerings') as typeof import('../src/services/purchases/offerings');
  const offering = await loadCurrentChinottoOffering();
  return offering.ok ? offering.packages.filter(plan => plan.kind !== 'lifetime' && plan.priceString) : [];
}

// A purchase is explicit. Never submit the thought, email or a client-chosen subscriber ID.
export async function activatePro(kind: ChinottoPackageKind | 'restore', plans: ChinottoPaywallPackage[]) {
  if (!canBuyPro()) throw new Error('Store unavailable');
  const auth = getOrInitAuth();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error('Sign in again');
  const { default: Purchases } = require('react-native-purchases') as typeof import('react-native-purchases');
  const { hasChinottoPro, restorePurchases } = require('../src/services/purchases/revenueCat') as typeof import('../src/services/purchases/revenueCat');
  const { purchaseChinottoPackage } = require('../src/services/purchases/purchasePackage') as typeof import('../src/services/purchases/purchasePackage');
  const customer = await proCustomer();
  if (auth.currentUser !== user) throw new Error('Account changed');
  const { customerInfo } = await Purchases.logIn(customer);
  if (auth.currentUser !== user || await Purchases.getAppUserID() !== customer) throw new Error('Account changed');
  if (kind === 'restore') {
    const restored = await restorePurchases();
    if (!restored) throw new Error('Restore unavailable');
    return hasChinottoPro(restored) ? 'verify' : 'missing';
  }
  if (hasChinottoPro(customerInfo)) return 'verify';
  if (kind === 'lifetime') throw new Error('Legacy purchases are restore-only');
  const plan = plans.find(p => p.kind === kind);
  if (!plan) throw new Error('Plan unavailable');
  const result = await purchaseChinottoPackage(plan.rcPackage);
  if (result.status === 'failed') throw result.error;
  return result.status === 'cancelled' ? 'cancelled' : 'verify';
}
