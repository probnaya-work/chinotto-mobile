import { Platform } from 'react-native';
import { aiEnvironment } from './aiEnvironment';
import { onAuthStateChanged } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { getOrInitFirestore } from '../sync/firebaseSync';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getOrInitApp } from '../sync/firebaseApp';
import { getOrInitAuth } from '../sync/firebaseAuth';
import { isFirebaseSyncConfigured } from '../sync/firebaseConfig';

export type Allowance = {
  appleSandbox?: boolean;
  remaining: number;
  inFlight: number;
  limit: number;
  pro: boolean;
  proLimit: number;
  resetsAt: string;
};
export type ThoughtAnswer = { answer: string; truncated: boolean; allowance?: Allowance };
type Request = { question: string; context: string } | { mode: 'status' | 'link' };

function valid(value: Allowance | undefined): value is Allowance {
  return !!value && typeof value.pro === 'boolean' && Number.isSafeInteger(value.limit)
    && value.limit > 0 && Number.isSafeInteger(value.remaining) && value.remaining >= 0
    && value.remaining <= value.limit && Number.isSafeInteger(value.proLimit) && value.proLimit >= value.limit
    && Number.isSafeInteger(value.inFlight) && value.inFlight >= 0 && Number.isFinite(Date.parse(value.resetsAt));
}

export class QuestionLimit extends Error {
  constructor(readonly allowance: Allowance) { super('Monthly question limit reached.'); }
}

async function request<T>(body: Request) {
  if (!isFirebaseSyncConfigured()) throw new Error('Online answers are unavailable in this build.');
  const auth = getOrInitAuth();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    throw new Error('Sign in to Chinotto in Sync settings to ask a question.');
  }
  const environment = await aiEnvironment();
  if (user !== auth.currentUser) throw new Error('Account changed');
  const appleSandbox = environment === 'sandbox' && Platform.OS === 'ios';
  const call = httpsCallable<Request, T>(
    getFunctions(getOrInitApp(), 'europe-west1'),
    environment === 'sandbox' ? 'askThoughtTestFlight' : 'askThought', { timeout: 'mode' in body ? 15000 : 100000 },
  );
  try {
    const { data } = await call(body);
    if (user !== auth.currentUser) throw new Error('Account changed');
    if ('mode' in body && body.mode === 'status') return { ...data, appleSandbox };
    return data;
  } catch (error) {
    const { code, details } = error as { code?: string; details?: { allowance?: Allowance } };
    if (code === 'functions/resource-exhausted') {
      if (valid(details?.allowance)) throw new QuestionLimit({ ...details.allowance, appleSandbox });
      throw new Error('Chinotto’s monthly AI budget has been reached. Try again next month.');
    }
    if (code === 'functions/failed-precondition') throw new Error('No answer was returned. Try rephrasing the question.');
    if (code === 'functions/invalid-argument' && !('mode' in body)) throw new Error('Shorten the question or thought and try again.');
    throw new Error('Could not reach Ask with AI. Check your connection and try again.');
  }
}

export async function questionAllowance() {
  const status = await request<Allowance>({ mode: 'status' });
  if (!valid(status)) throw new Error('Could not check your questions. Try again.');
  return status;
}

export async function proCustomer() {
  const { customer } = await request<{ customer: string }>({ mode: 'link' });
  if (!customer) throw new Error('Could not reach the store.');
  return customer;
}

export async function askThought(question: string, context: string): Promise<ThoughtAnswer> {
  const result = await request<ThoughtAnswer>({ question, context });
  if (typeof result?.answer !== 'string' || !result.answer.trim()) throw new Error('Empty answer');
  return result;
}

export function watchQuestionAccount(close: () => void) {
  if (!isFirebaseSyncConfigured()) return;
  const auth = getOrInitAuth();
  const uid = auth.currentUser?.uid;
  return onAuthStateChanged(auth, next => {
    if (next?.uid !== uid) close();
  });
}

export async function reportReply(reply: string) {
  const user = getOrInitAuth().currentUser;
  if (!user || user.isAnonymous || !reply.trim()) throw new Error('Cannot send report');
  await addDoc(collection(getOrInitFirestore(), 'users', user.uid, 'reports'), {
    kind: 'ai-reply', text: reply, createdAt: serverTimestamp(),
  });
}
