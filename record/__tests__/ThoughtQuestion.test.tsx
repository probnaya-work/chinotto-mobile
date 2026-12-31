import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThoughtQuestion } from '../ui/ThoughtQuestion';
import { Linking, Platform } from 'react-native';
import { activatePro, canBuyPro, loadAiPlans } from '../aiPlans';
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from '../../monetization/legalLinks';
import { askThought, questionAllowance, reportReply } from '../askThought';
import { aiHandoffDraft } from '../aiHandoff';
import { toMaterial } from '../__testsupport__/prototypeCorpus';

jest.mock('../aiPlans', () => ({
  canBuyPro: jest.fn(() => true), loadAiPlans: jest.fn(async () => []), activatePro: jest.fn(),
}));
jest.mock('../askThought', () => ({
  watchQuestionAccount: jest.fn(), reportReply: jest.fn(), askThought: jest.fn(),
  questionAllowance: jest.fn(async () => ({remaining: 5, limit: 5, pro: false, proLimit: 300, inFlight: 0, resetsAt: '2035-01-01T00:00:00Z'})),
  QuestionLimit: class extends Error {},
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(canBuyPro).mockReturnValue(true);
});

const thought = toMaterial({ id:'one', kind:'text', text:'rain again', at:1000 });
  function Example({ entry = thought }: { entry?: typeof thought }) {
    const [draft,setDraft] = useState(aiHandoffDraft(entry,'reply'));
    return <ThoughtQuestion thought={entry} draft={draft} edit={patch=>setDraft(d=>({...d,...patch}))}
      close={jest.fn()} saveReply={jest.fn()} />;
  }
it('waits for an explicit question and allows retry after an offline failure without duplicate requests', async () => {
  render(<Example/>);
  await screen.findByText('5 free questions left this month', {}, {timeout: 4000});
  expect(screen.getByRole('button',{name:'Send to Google Gemini'})).toBeDisabled();
  fireEvent.changeText(screen.getByLabelText('question for AI'),'What should I record?');
  jest.mocked(askThought).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({answer:'Listen for rain.',truncated:false});
  await act(async()=>{
    const send = screen.getByRole('button',{name:'Send to Google Gemini'});
    fireEvent.press(send); fireEvent.press(send);
  });
  expect(askThought).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert')).toHaveTextContent('Offline');
  await act(async()=>{fireEvent.press(screen.getByRole('button',{name:'Send to Google Gemini'}));});
  expect(screen.getByText('Listen for rain.')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Save with this thought'})).toBeTruthy();
});

const last = { remaining: 1, limit: 5, pro: false, proLimit: 300, inFlight: 0, resetsAt: '2035-01-01T00:00:00Z' };
const empty = { ...last, remaining: 0 };

it('keeps the fifth reply and Save in view without opening a purchase screen', async () => {
  jest.mocked(questionAllowance).mockResolvedValueOnce(last);
  jest.mocked(askThought).mockResolvedValueOnce({answer:'Listen for rain.',truncated:false,allowance:empty});
  render(<Example/>);
  await screen.findByText('1 free question left this month');
  fireEvent.changeText(screen.getByLabelText('question for AI'), 'What next?');
  fireEvent.press(screen.getByRole('button',{name:'Send to Google Gemini'}));
  await screen.findByText('Listen for rain.');
  expect(screen.getByText('Save with this thought')).toBeTruthy();
  expect(screen.getByText('5 more questions on 1 January.')).toBeTruthy();
  expect(screen.queryByText('Chinotto Pro')).toBeNull();
});

it('only loads prices on request, supports cancel, legal links and server-verified restore', async () => {
  jest.mocked(questionAllowance).mockResolvedValueOnce(empty);
  jest.mocked(loadAiPlans).mockResolvedValueOnce([{kind:'monthly', priceString:'€3.50'}] as never);
  const link = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  render(<Example/>);
  await screen.findByText('5 more on 1 January.');
  expect(screen.queryByLabelText('question for AI')).toBeNull();
  expect(loadAiPlans).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Chinotto Pro'));
  await screen.findByText('Monthly');
  fireEvent.press(screen.getByText('Terms'));
  fireEvent.press(screen.getByText('Privacy'));
  expect(link).toHaveBeenCalledWith(TERMS_OF_USE_URL);
  expect(link).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
  link.mockRestore();
  jest.mocked(activatePro).mockResolvedValueOnce('cancelled');
  await act(async () => { fireEvent.press(screen.getByText('Subscribe · €3.50 a month')); });
  expect(screen.queryByLabelText('question for AI')).toBeNull();
  jest.mocked(activatePro).mockResolvedValueOnce('verify');
  jest.mocked(questionAllowance).mockResolvedValueOnce({...empty, pro:true, limit:300, remaining:295});
  fireEvent.press(screen.getByText('Restore purchases'));
  await screen.findByText('Pro · 295 questions left this month');
  expect(screen.getByLabelText('question for AI')).toBeTruthy();
});

it('shows the reset date without a broken checkout on Android or an upsell to a Pro user', async () => {
  jest.mocked(canBuyPro).mockReturnValue(false);
  jest.mocked(questionAllowance).mockResolvedValueOnce(empty);
  const first = render(<Example/>);
  await screen.findByText('5 more on 1 January.');
  expect(screen.queryByText('Chinotto Pro')).toBeNull();
  first.unmount();
  jest.mocked(questionAllowance).mockResolvedValueOnce({...empty, pro:true, limit:300});
  render(<Example/>);
  await screen.findByText('300 more on 1 January.');
  expect(screen.queryByText('Chinotto Pro')).toBeNull();
});

it('only previews changed text and never exposes a removed invitation', async () => {
  render(<Example entry={{...thought, body:'see chinotto-contact:secret', selectedText:'x'.repeat(8001)}} />);
  await screen.findByText('Text shortened. Private link details removed.');
  fireEvent.press(screen.getByText('Preview text ↓'));
  expect(screen.getByText(/Saved quotation:.*\[…\].*private invitation removed/s)).toBeTruthy();
  expect(screen.queryByText(/secret/)).toBeNull();
  fireEvent.press(screen.getByText('Close preview ↑'));
  expect(screen.queryByText(/private invitation removed/)).toBeNull();
});

it('keeps the source link opt-in separate from previewing text', async () => {
  render(<Example entry={{...thought, url:'https://example.com/article?token=private'}} />);
  await screen.findByText('Only this thought and your question go to Google Gemini.');
  fireEvent.press(screen.getByRole('checkbox'));
  expect(screen.getByText(/including the source link/)).toBeTruthy();
  expect(screen.queryByText(/token=private/)).toBeNull();
  expect(screen.queryByText(/Preview text/)).toBeNull();
});

it('sends an ordinary thought without duplicating it and requires separate permission for a report', async () => {
  jest.mocked(askThought).mockClear().mockResolvedValueOnce({answer:'Reply only', truncated:false});
  render(<Example/>);
  await screen.findByText('Only this thought and your question go to Google Gemini.');
  expect(screen.queryByText(/Review text|Preview text|Hide text|rain again/)).toBeNull();
  expect(askThought).not.toHaveBeenCalled();
  const field = screen.getByLabelText('question for AI');
  fireEvent.changeText(field,'https://getchinotto.app/invite#name:private');
  expect(screen.getByRole('button',{name:'Send to Google Gemini'})).toBeDisabled();
  fireEvent.changeText(field,'Question only');
  fireEvent.press(screen.getByRole('button',{name:'Send to Google Gemini'}));
  await screen.findByText('Reply only');
  expect(askThought).toHaveBeenCalledWith('Question only', 'My thought:\nrain again');
  fireEvent.press(screen.getByText('Report reply'));
  expect(reportReply).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Cancel'));
  fireEvent.press(screen.getByText('Report reply'));
  fireEvent.press(screen.getByText('Send report'));
  await screen.findByText('Reply reported.');
  expect(jest.mocked(reportReply).mock.calls).toEqual([['Reply only']]);
});

it('restores before the first question without asking Gemini or loading checkout', async () => {
  jest.mocked(canBuyPro).mockReturnValue(true);
  render(<Example/>);
  await screen.findByText('5 free questions left this month');
  fireEvent.changeText(screen.getByLabelText('question for AI'), 'Keep my draft');
  jest.mocked(activatePro).mockResolvedValueOnce('verify');
  jest.mocked(questionAllowance).mockResolvedValueOnce({...last, pro:true, limit:300, remaining:300});
  const restore = screen.getByText('Restore purchases');
  await act(async () => { fireEvent.press(restore); fireEvent.press(restore); });
  expect(activatePro).toHaveBeenCalledTimes(1);
  expect(activatePro).toHaveBeenCalledWith('restore', []);
  expect(screen.getByText('Pro · 300 questions left this month')).toBeTruthy();
  expect(screen.queryByText('Restore purchases')).toBeNull();
  expect(screen.getByDisplayValue('Keep my draft')).toBeTruthy();
  expect(loadAiPlans).not.toHaveBeenCalled();
  expect(askThought).not.toHaveBeenCalled();
});

it('lets a Play tester check prices and restore without using a free question', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const previous = process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT;
  process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT = '1';
  try {
    jest.mocked(loadAiPlans).mockResolvedValueOnce([{kind:'monthly', priceString:'€3.50'}] as never);
    render(<Example/>);
    await screen.findByText('Play test · 5 free questions left this month');
    expect(screen.queryByText(/used your/)).toBeNull();
    expect(loadAiPlans).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText('Chinotto Pro'));
    await screen.findByText('Monthly');
    expect(screen.getByText(/Google Play test card.*may charge/)).toBeTruthy();
    expect(screen.queryByText(/TestFlight|App Store/)).toBeNull();
    expect(activatePro).not.toHaveBeenCalled();
    jest.mocked(activatePro).mockResolvedValueOnce('missing');
    fireEvent.press(screen.getByText('Restore purchases'));
    await screen.findByText('No Pro purchase found for this Google Play account.');
    jest.mocked(activatePro).mockResolvedValueOnce('verify');
    jest.mocked(questionAllowance).mockResolvedValueOnce({...last, pro:true, limit:300, remaining:300});
    fireEvent.press(screen.getByText('Restore purchases'));
    await screen.findByText('Play test · Pro · 300 questions left this month');
    expect(screen.queryByText('Chinotto Pro')).toBeNull();
    expect(askThought).not.toHaveBeenCalled();
  } finally {
    jest.restoreAllMocks();
    if (previous == null) delete process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT;
    else process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT = previous;
  }
});

it('distinguishes TestFlight from paid purchases and keeps the free allowance', async () => {
  const previous = process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT;
  process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT = '1';
  try {
    jest.mocked(canBuyPro).mockReturnValue(true);
    jest.mocked(activatePro).mockResolvedValueOnce('missing');
    render(<Example/>);
    fireEvent.press(await screen.findByText('Restore test purchases'));
    await screen.findByText('No test purchase found. Paid App Store subscriptions are separate.');
    expect(screen.getByText('TestFlight · 5 free questions left this month')).toBeTruthy();
    expect(askThought).not.toHaveBeenCalled();
  } finally {
    if (previous == null) delete process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT;
    else process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT = previous;
  }
});

it('waits for server confirmation and keeps the question usable when confirmation is delayed', async () => {
  render(<Example/>);
  await screen.findByText('Restore purchases');
  fireEvent.changeText(screen.getByLabelText('question for AI'), 'Still here?');
  jest.mocked(activatePro).mockResolvedValueOnce('verify');
  fireEvent.press(screen.getByText('Restore purchases'));
  await screen.findByText('Waiting for Pro to activate. Check again in a moment.');
  expect(screen.getByText('5 free questions left this month')).toBeTruthy();
  expect(screen.getByRole('button', {name:'Send to Google Gemini'})).toBeEnabled();
  jest.mocked(questionAllowance).mockResolvedValueOnce({...last, pro:true, limit:300, remaining:299});
  fireEvent.press(screen.getByText('Check again'));
  await screen.findByText('Pro · 299 questions left this month');
  expect(screen.getByRole('button', {name:'Send to Google Gemini'})).toBeEnabled();
  expect(activatePro).toHaveBeenCalledTimes(1);
  expect(askThought).not.toHaveBeenCalled();
});

it('keeps restore hidden in a build without purchases', async () => {
  jest.mocked(canBuyPro).mockReturnValue(false);
  render(<Example/>);
  await screen.findByText('5 free questions left this month');
  expect(screen.queryByText('Restore purchases')).toBeNull();
});

it('offers the same plans before the free limit in Apple Sandbox and production', async () => {
  for (const appleSandbox of [true, false]) {
    jest.mocked(questionAllowance).mockResolvedValueOnce({...last, appleSandbox});
    jest.mocked(loadAiPlans).mockResolvedValueOnce([{kind:'yearly', priceString:'€29.99'}] as never);
    const view = render(<Example/>);
    fireEvent.press(await screen.findByText('Chinotto Pro'));
    await screen.findByText('Yearly');
    expect(Boolean(screen.queryByText(/Apple Sandbox · Test purchases/))).toBe(appleSandbox);
    expect(screen.queryByText(/TestFlight/)).toBeNull();
    expect(screen.getByText('Restore purchases')).toBeTruthy();
    expect(askThought).not.toHaveBeenCalled();
    view.unmount();
  }
});
