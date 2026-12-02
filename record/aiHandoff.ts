import type { Material } from './model/material';

const CONTEXT_FIELD_LIMIT = 8000;

export type AiHandoffDraft = {
  fragmentId: string;
  replyId: string;
  mode: 'question' | 'reply';
  question: string;
  includeSource: boolean;
  reply: string;
  replySource: string;
};

/** Keep the exact supplied URL, including a conversation's query and fragment. */
export function webSource(value: string) {
  const text = value.trim();
  if (!/^https?:\/\/\S+$/i.test(text)) return null;
  try { return new URL(text).hostname ? text : null; }
  catch { return null; }
}

export function canAskWithAi(thought: Material) {
  return Boolean(thoughtWords(thought) || thought.selectedText?.trim() || (thought.url && webSource(thought.url)));
}

function thoughtWords(thought: Material) {
  const body = thought.body.trim();
  return thought.url === body ? '' : body;
}

export function aiHandoffDraft(thought: Material, replyId: string): AiHandoffDraft {
  return {
    fragmentId: thought.id, replyId, mode: 'question', question: '',
    includeSource: !thoughtWords(thought) && !thought.selectedText?.trim(),
    reply: '', replySource: '',
  };
}

function contextField(value: string) {
  const text = value.trim();
  if (text.length <= CONTEXT_FIELD_LIMIT) return text;
  return `${text.slice(0, CONTEXT_FIELD_LIMIT).replace(/[\uD800-\uDBFF]$/u, '')}\n[…]`;
}

export function aiContext(thought: Material, includeSource: boolean): string {
  const quote = contextField(thought.selectedText ?? '');
  const body = contextField(thoughtWords(thought));
  const url = includeSource && thought.url ? webSource(thought.url) : null;
  const sections: string[] = [];
  if (quote) sections.push(`Saved quotation:\n${quote}`);
  if (body) {
    const label = thought.origin === 'ai-reply' ? 'Saved AI reply'
      : quote ? 'My note' : thought.method === 'shared' ? 'Saved fragment' : 'My thought';
    sections.push(`${label}:\n${body}`);
  }
  if (url) sections.push(`Source link:\n${url}`);
  return sections.join('\n\n');
}

export function aiPrompt(question: string, context: string) {
  const text = question.trim();
  return text && context ? `My question:\n${text}\n\nContext for reference:\n${context}` : null;
}
