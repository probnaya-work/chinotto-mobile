import React, { useState } from 'react';
import { Animated, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AiHandoffSheet } from '../ui/AiHandoffSheet';
import { aiContext, aiHandoffDraft, aiPrompt } from '../aiHandoff';
import { toMaterial } from '../__testsupport__/prototypeCorpus';

jest.mock('expo-clipboard', () => ({
  isPasteButtonAvailable: true,
  ClipboardPasteButton: (props: object) => require('react').createElement(require('react-native').View, props),
  getStringAsync: jest.fn(async () => ''),
  setStringAsync: jest.fn(async () => true),
}));

const thought = toMaterial({ id: 'one', kind: 'text', text: 'a morning without screens', at: 1000 });
const initial = { ...aiHandoffDraft(thought, 'reply-id'), question: 'What could I try?' };

function mount(saveReply = jest.fn(async (_body: string, _url: string | null) => true)) {
  const close = jest.fn();
  function Surface() {
    const [draft, setDraft] = useState(initial);
    return <AiHandoffSheet thought={thought} draft={draft} edit={(changes) => setDraft((d) => ({ ...d, ...changes }))}
      close={close} saveReply={saveReply} keyboardInset={new Animated.Value(0)} />;
  }
  render(<Surface />);
  return { close, saveReply };
}

const paste = (text: string) => fireEvent.press(screen.getByTestId('paste-ai-reply'), { type: 'text', text });

beforeEach(() => { jest.clearAllMocks(); });
afterEach(() => { jest.restoreAllMocks(); });

it('does not read the clipboard on opening and saves a full native paste without another form', async () => {
  const h = mount();
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('AI reply')).toBeNull();
  expect(screen.queryByLabelText('reply source link')).toBeNull();
  const reply = 'BEGIN\n' + 'A complete answer.\n'.repeat(1000) + 'END';
  await act(async () => { paste(reply); });
  expect(h.saveReply).toHaveBeenCalledWith(reply, null);
  expect(h.close).toHaveBeenCalledTimes(1);
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled();
});

it('rejects empty text and the known copied prompt instead of saving them as AI replies', async () => {
  const h = mount();
  await act(async () => { paste('  '); });
  expect(screen.getByRole('alert')).toHaveTextContent(/copy the AI reply first/);
  await act(async () => { paste(aiPrompt(initial.question, aiContext(thought, false))!); });
  expect(screen.getByRole('alert')).toHaveTextContent(/that is the prompt/);
  await act(async () => { fireEvent.press(screen.getByTestId('paste-ai-reply'), { type: 'image' }); });
  expect(h.saveReply).not.toHaveBeenCalled();
  expect(h.close).not.toHaveBeenCalled();
});

it('keeps a failed paste and retries it without another clipboard read', async () => {
  const save = jest.fn(async (_body: string, _url: string | null) => false);
  const h = mount(save);
  await act(async () => { paste('Keep this complete answer.'); });
  expect(screen.getByText('Keep this complete answer.')).toBeTruthy();
  expect(h.close).not.toHaveBeenCalled();
  save.mockResolvedValueOnce(true);
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'try saving again' })); });
  expect(save).toHaveBeenNthCalledWith(2, 'Keep this complete answer.', null);
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled();
  expect(h.close).toHaveBeenCalledTimes(1);
});

it('does not save overlapping or repeated paste events twice', async () => {
  let finish!: (value: boolean) => void;
  const save = jest.fn((_body: string, _url: string | null) => new Promise<boolean>((resolve) => { finish = resolve; }));
  const h = mount(save);
  await act(async () => { paste('The answer.'); paste('The answer.'); });
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'close' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'share prompt' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'copy prompt' })).toBeDisabled();
  await act(async () => { finish(true); });
  await act(async () => { paste('The answer.'); });
  expect(save).toHaveBeenCalledTimes(1);
  expect(h.close).toHaveBeenCalledTimes(1);
});

it('reads the clipboard on the explicit fallback action and saves immediately', async () => {
  jest.replaceProperty(Clipboard, 'isPasteButtonAvailable', false);
  jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('An answer from the other app.');
  const h = mount();
  expect(Clipboard.getStringAsync).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'paste reply' })); });
  expect(Clipboard.getStringAsync).toHaveBeenCalledTimes(1);
  expect(h.saveReply).toHaveBeenCalledWith('An answer from the other app.', null);
  expect(h.close).toHaveBeenCalledTimes(1);
});

it('keeps the sheet usable if the fallback clipboard read fails', async () => {
  jest.replaceProperty(Clipboard, 'isPasteButtonAvailable', false);
  jest.mocked(Clipboard.getStringAsync).mockRejectedValueOnce(new Error('Unavailable'));
  const h = mount();
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'paste reply' })); });
  expect(screen.getByRole('alert')).toHaveTextContent(/could not paste/);
  expect(h.saveReply).not.toHaveBeenCalled();
  expect(h.close).not.toHaveBeenCalled();
});

it('shares and copies the full current prompt from the quiet actions', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  mount();
  const question = 'How could I protect a quiet morning?';
  fireEvent.changeText(screen.getByLabelText('question for AI'), question);
  const prompt = aiPrompt(question, aiContext(thought, false));
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'share prompt' })); });
  expect(share).toHaveBeenCalledWith({ message: prompt });
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'copy prompt' })); });
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith(prompt, { ios: { localOnly: true } });
});

it('keeps both prompt actions unavailable until a question is written', async () => {
  const share = jest.spyOn(Share, 'share');
  mount();
  fireEvent.changeText(screen.getByLabelText('question for AI'), '   ');
  expect(screen.getByRole('button', { name: 'share prompt' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'copy prompt' })).toBeDisabled();
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'share prompt' }));
    fireEvent.press(screen.getByRole('button', { name: 'copy prompt' }));
  });
  expect(share).not.toHaveBeenCalled();
  expect(Clipboard.setStringAsync).not.toHaveBeenCalled();
});
