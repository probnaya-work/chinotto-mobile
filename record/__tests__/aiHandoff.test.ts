import { aiContext, aiHandoffDraft, aiPrompt, webSource } from '../aiHandoff';
import { toMaterial } from '../__testsupport__/prototypeCorpus';

const original = toMaterial({ id: 'one', kind: 'text', text: 'a thought', at: 1000 });

it('keeps quotation, note and the optional source link distinct in the prompt', () => {
  const url = 'https://example.com/conversation?id=42#answer';
  const thought = { ...original, body: 'keep for review', selectedText: 'A short quotation.', url };
  expect(aiHandoffDraft(thought, 'draft').includeSource).toBe(false);
  expect(aiPrompt('  How can I use this?  ', aiContext(thought, false))).toBe(
    'My question:\nHow can I use this?\n\nContext for reference:\nSaved quotation:\nA short quotation.\n\nMy thought:\nkeep for review'
  );
  expect(aiContext(thought, true)).toContain('Source link:\nhttps://example.com/conversation');
  expect(aiPrompt('   ', aiContext(thought, true))).toBeNull();
});

it('shows a link-only thought exactly once and only when its link is included', () => {
  const url = 'https://example.com/article';
  const thought = { ...original, url, body: url };
  expect(aiHandoffDraft(thought, 'draft').includeSource).toBe(false);
  expect(aiContext(thought, true)).toBe(`Source link:\n${url}`);
  expect(aiPrompt('What is here?', aiContext(thought, false))).toBeNull();
});

it('clips long excerpts visibly and accepts only web URLs as conversation sources', () => {
  const response = { ...original, origin: 'ai-reply', body: 'x'.repeat(7999) + '🍊' + 'last words' };
  const context = aiContext(response, false);
  expect(context).toBe('Saved AI reply:\n' + 'x'.repeat(7999) + '\n[…]');
  expect(webSource('  https://example.com/c/42?ref=share#answer-2  ')).toBe('https://example.com/c/42');
  expect(webSource('javascript:alert(1)')).toBeNull();
  expect(webSource('https://example.com/ more words')).toBeNull();
});

it('omits source credentials and private invitations even in pasted text', () => {
  const invite = 'https://getchinotto.app/invite#name:private';
  expect(webSource(invite)).toBeNull();
  expect(webSource('https://me:password@example.com/test')).toBeNull();
  expect(aiContext({ ...original, body: 'see ' + invite, selectedText: 'chinotto-contact:private' }, true))
    .not.toContain(':private');
  expect(aiContext({ ...original, body: 'https://example.com/path?token=private' }, false)).toBe('');
});
