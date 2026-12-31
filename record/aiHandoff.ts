import type { Material } from './model/material';

const CONTEXT_FIELD_LIMIT = 8000;

export type AiHandoffDraft = {
  fragmentId: string;
  replyId: string;
  question: string;
  includeSource: boolean;
  reply: string;
  truncated?: boolean;
};

// Invitations grant access to a contact relationship. Never include a code in a model request.
export function withoutInvitations(value: string) {
  return value.replace(/(?:https?:\/\/(?:www\.)?getchinotto\.app\/invite(?:[/?#]\S*)?|chinotto:\/\/invite\S*|chinotto-contact:\S+)/gi,
    '[private invitation removed]');
}
export function webSource(value: string) {
  const text = value.trim();
  if (!/^https?:\/\/\S+$/i.test(text)) return null;
  if (withoutInvitations(text) !== text) return null;
  try {
    const parsed = new URL(text);
    if (!parsed.hostname || parsed.username || parsed.password) return null;
    return text.split(/[?#]/, 1)[0];
  }
  catch { return null; }
}

export function sourceForAi(thought: Material) {
  return webSource(thought.url?.trim() || thought.body);
}

export function canAskWithAi(thought: Material) {
  return Boolean(thoughtWords(thought) || thought.selectedText?.trim() || sourceForAi(thought));
}

function thoughtWords(thought: Material) {
  const body = thought.body.trim();
  return thought.url?.trim() === body || /^https?:\/\/\S+$/i.test(body) ? '' : body;
}

export function aiHandoffDraft(thought: Material, replyId: string): AiHandoffDraft {
  return {
    fragmentId: thought.id, replyId, question: '',
    includeSource: false,
    reply: '',
  };
}

function contextField(value: string) {
  const original = value.trim();
  const text = withoutInvitations(original).replace(/https?:\/\/[^\s]+/gi, url =>
    webSource(url) ?? '[private link removed]');
  const shortened = text.length > CONTEXT_FIELD_LIMIT;
  const content = shortened ? `${text.slice(0, CONTEXT_FIELD_LIMIT).replace(/[\uD800-\uDBFF]$/u, '')}\n[…]` : text;
  return { content, shortened, linksChanged: text !== original };
}

export function prepareAiContext(thought: Material, includeSource: boolean) {
  const quote = contextField(thought.selectedText ?? '');
  const body = contextField(thoughtWords(thought));
  const url = includeSource ? sourceForAi(thought) : null;
  const sections: string[] = [];
  if (quote.content) sections.push(`Saved quotation:\n${quote.content}`);
  if (body.content) {
    const label = thought.origin === 'ai-reply' ? 'Saved AI reply'
      : !quote.content && thought.method === 'shared' ? 'Saved text' : 'My thought';
    sections.push(`${label}:\n${body.content}`);
  }
  if (url) sections.push(`Source link:\n${url}`);
  return {
    context: sections.join('\n\n'),
    shortened: quote.shortened || body.shortened,
    linksChanged: quote.linksChanged || body.linksChanged,
  };
}

export function aiContext(thought: Material, includeSource: boolean): string {
  return prepareAiContext(thought, includeSource).context;
}

export function aiPrompt(question: string, context: string) {
  const text = question.trim();
  return text && context ? `My question:\n${text}\n\nContext for reference:\n${context}` : null;
}
