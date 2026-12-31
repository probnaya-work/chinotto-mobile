import { aiEnvironment } from '../aiEnvironment';
import { askThought, proCustomer, questionAllowance } from '../askThought';
import { httpsCallable } from 'firebase/functions';
jest.mock('../aiEnvironment', () => ({aiEnvironment: jest.fn()}));
jest.mock('../../sync/firebaseConfig', () => ({ isFirebaseSyncConfigured: () => true }));
jest.mock('../../sync/firebaseApp', () => ({ getOrInitApp: () => ({}) }));
jest.mock('../../sync/firebaseSync', () => ({}));
jest.mock('../../sync/firebaseAuth', () => ({
  getOrInitAuth: () => ({ authStateReady: async () => {}, currentUser: {uid:'tester'} }),
}));
jest.mock('firebase/auth', () => ({}));
jest.mock('firebase/firestore', () => ({}));
jest.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: jest.fn(() => async (request: {mode?: string}) => ({
    data: request.mode === 'link' ? {customer: 'test-link'} : request.mode === 'status'
      ? {limit:5, remaining:5, proLimit:300, inFlight:0, pro:false, resetsAt:'2030-01-01'}
      : {answer:'Answer'},
  })),
}));
it.each(['sandbox','production'] as const)('uses the %s callable for status, linking and questions', async mode => {
  jest.clearAllMocks();
  jest.mocked(aiEnvironment).mockResolvedValue(mode);
  expect((await questionAllowance()).appleSandbox).toBe(mode === 'sandbox');
  expect(await proCustomer()).toBe('test-link');
  expect((await askThought('Next?', 'An idea')).answer).toBe('Answer');
  expect(jest.mocked(httpsCallable).mock.calls.map(call=>call[1])).toEqual(
    Array(3).fill(mode === 'sandbox' ? 'askThoughtTestFlight' : 'askThought'));
});
