import { Platform } from 'react-native';

/** Privacy Policy and Terms of Use links shown on the paywall (required for auto-renewable subscriptions). */

export const PRIVACY_POLICY_URL = 'https://getchinotto.app/privacy';

export const MANAGE_SUBSCRIPTIONS_URL = Platform.OS === 'android'
  ? 'https://play.google.com/store/account/subscriptions'
  : 'https://apps.apple.com/account/subscriptions/';

/** Apple standard licence applies only to the iOS app. */
export const TERMS_OF_USE_URL = Platform.OS === 'android'
  ? 'https://getchinotto.app/terms'
  : 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
