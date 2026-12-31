import { Platform } from 'react-native';
import { isPaywallEnabled } from '../../../monetization/paywallConfig';
import { REVENUECAT_IOS_API_KEY } from './constants';

// Android checkout needs its own explicit build opt-in and Play SDK key.
// A key left in the environment cannot enable billing by itself.
export function androidProKey() {
  if (Platform.OS !== 'android' || process.env.EXPO_PUBLIC_ENABLE_ANDROID_PRO !== '1' || !isPaywallEnabled()) return '';
  const key = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY?.trim();
  return key?.startsWith('goog_') ? key : '';
}

export function canOfferPro() {
  if (Platform.OS === 'android') return Boolean(androidProKey());
  return Platform.OS === 'ios' && isPaywallEnabled() && REVENUECAT_IOS_API_KEY.startsWith('appl_');
}
