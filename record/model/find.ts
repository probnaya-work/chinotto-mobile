/**
 * Find.
 *
 * Typing `/` turns the capture field into Find and the record filters live underneath. There
 * is no Find surface and no results page: the record is the results, arranged by distance as
 * it always is.
 *
 * Literal search filters the record. When it finds nothing, related-word suggestions may
 * offer material sharing vocabulary with the query. These are not semantic matches.
 */

import { displayText, hay, type Material } from './material';
import { dayLabel, monthLabel, MS_DAY } from './time';
import { substantiveToken, tokens } from './words';

import { MEANING_CANDIDATES, meaningTextExcerpt, sampleAcrossRecord } from './connections';

/** Find is a mode of the capture field, entered with a leading slash. */
export const FIND_PREFIX = '/';

export type FindState =
  | { mode: 'capture' }
  | { mode: 'find'; query: string; active: boolean };

/**
 * Reads the capture field. `active` is false for a bare `/` — the mode has been entered but
 * there is nothing to look for yet, so the record is not filtered.
 */
export function readField(input: string): FindState {
  if (!input.startsWith(FIND_PREFIX)) return { mode: 'capture' };
  const query = input.slice(1).trim().toLowerCase();
  return { mode: 'find', query, active: query.length > 0 };
}

/** Literal substring, over body, title, domain and any quotation. */
export function findInWords(material: Material[], query: string): Material[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return material.filter((m) => m.removedAt === null && hay(m).includes(q));
}

export type Guess = {
  material: Material;
  /** How many distinct substantial words it shares with the query. */
  overlap: number;
  excerpt: string;
  when: string;
};

/** How many guesses the empty state offers. Three, as drawn. */
export const MAX_GUESSES = 3;

/**
 * Ranked by shared vocabulary, then by recency. A suggestion must have word evidence;
 * an unrelated record is never substituted when there is nothing to offer.
 */
export function guessFor(
  query: string,
  material: Material[],
  now: number,
  rejected: Record<string, boolean> = {}
): Guess[] {
  const queryStems = new Set(tokens(query).filter(substantiveToken).map((token) => token.s));
  if (queryStems.size === 0) return [];
  const best: Guess[] = [];
  for (const thought of material) {
    if (thought.removedAt !== null || rejected[thought.id]) continue;
    const body = displayText(thought);
    const quote = thought.selectedText ?? '';
    const bodyOverlap = overlapWithQuery(body, queryStems);
    const quoteOverlap = overlapWithQuery(quote, queryStems);
    const overlap = Math.max(bodyOverlap, quoteOverlap);
    if (!overlap) continue;
    const last = best[MAX_GUESSES - 1];
    if (last && (overlap < last.overlap || (overlap === last.overlap && thought.at <= last.material.at))) continue;
    const text = quoteOverlap >= bodyOverlap ? quote : body;
    best.push({
      material: thought,
      overlap,
      excerpt: guessExcerpt(text, queryStems),
      when: now - thought.at < 7 * MS_DAY ? dayLabel(thought.at, now) : monthLabel(thought.at, now),
    });
    best.sort((a, b) => b.overlap - a.overlap || b.material.at - a.material.at);
    if (best.length > MAX_GUESSES) best.pop();
  }
  return best;
}

function overlapWithQuery(text: string, queryStems: ReadonlySet<string>) {
  if (!text) return 0;
  return new Set(tokens(text).filter((token) => substantiveToken(token) && queryStems.has(token.s))
    .map((token) => token.s)).size;
}

function guessExcerpt(value: string, queryStems: ReadonlySet<string>) {
  const text = value.trim();
  const first = tokens(text).find((token) => substantiveToken(token) && queryStems.has(token.s));
  const offset = first ? text.toLowerCase().indexOf(first.w) : 0;
  const start = Math.max(0, offset - 30);
  const end = start + 120;
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

export function meaningQuery(query: string) {
  return tokens(query).filter(substantiveToken).length >= 2 ? meaningTextExcerpt(query, 0) : null;
}

export function sharedMeaningExcerpt(thought: Material) {
  if (thought.method !== 'shared' || thought.removedAt !== null) return null;
  return meaningTextExcerpt(thought.selectedText ?? '') ?? meaningTextExcerpt(thought.body);
}

export function sharedMeaningCandidates(newestFirst: Material[]) {
  const eligible = newestFirst.filter((thought) => thought.method === 'shared' && thought.removedAt === null &&
    (thought.selectedText || thought.body));
  return sampleAcrossRecord(eligible, MEANING_CANDIDATES).flatMap((thought) => {
    const excerpt = sharedMeaningExcerpt(thought);
    return excerpt ? [{ id: thought.id, excerpt }] : [];
  });
}

/** The count always describes the literal matches actually shown in the record. */
export function findSummary(count: number): string {
  return `${count} · in words`;
}
