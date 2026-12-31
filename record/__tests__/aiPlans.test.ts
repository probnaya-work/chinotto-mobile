import { activatePro, loadAiPlans } from '../aiPlans';

jest.mock('../../src/services/purchases/proAvailability', () => ({canOfferPro: () => true}));
jest.mock('../../src/services/purchases/offerings', () => ({
  loadCurrentChinottoOffering: async () => ({ok:true, packages:[
    {kind:'lifetime',priceString:'$59.99'}, {kind:'monthly',priceString:'$3.99'},
    {kind:'yearly',priceString:'$29.99'}, {kind:'monthly',priceString:''},
  ]}),
}));
jest.mock('../../sync/firebaseAuth', () => {
  const auth = { currentUser: {isAnonymous:false} };
  return { getOrInitAuth: () => auth };
});
jest.mock('../askThought', () => ({ proCustomer: async () => 'server-customer' }));
jest.mock('react-native-purchases', () => ({
  __esModule:true, default:{
    logIn: async () => ({customerInfo:{}}),
    getAppUserID: async () => 'server-customer',
  },
}));
jest.mock('../../src/services/purchases/revenueCat', () => ({
  hasChinottoPro: (info: { lifetime?:boolean }) => info.lifetime,
  restorePurchases: async () => ({lifetime:true}),
}));
jest.mock('../../src/services/purchases/purchasePackage', () => ({
  purchaseChinottoPackage: () => { throw Error('unexpected checkout'); },
}));

it('shows only priced subscriptions and restores legacy Lifetime without selling it', async () => {
  const plans = await loadAiPlans();
  expect(plans.map(plan => plan.kind)).toEqual(['monthly','yearly']);
  await expect(activatePro('lifetime',plans)).rejects.toThrow('restore-only');
  await expect(activatePro('restore',plans)).resolves.toBe('verify');
});
