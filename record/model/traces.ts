/**
 * Traces — what else in the record touches this Line, and how sure the product is about it.
 *
 * The epistemic split is the whole feature and is not negotiable:
 *
 *   * **seen** — the two share an actual run of words. The interface says `same words`, shows
 *     the run highlighted in context, and does not ask.
 *   * **guess** — they share vocabulary but no phrase. The interface says `a guess`, sets it
 *     in italic, and offers `yes · not this`. A guess must never be dressed up as a fact.
 *
 * A port of `traces()` from the shared `chinotto-data.js`, extended with the two things the
 * durable model has and the prototype's in-memory version did not: same-source encounters
 * (desktop's `same_source`) and persisted judgements. A `not this` is a decision a person
 * made, so it is canonical and survives every recomputation.
 */

import { displayText, isEncounter, type Material } from './material';
import { sharedCount, sharedRun, tokens, type Token } from './words';

export type TraceKind = 'seen' | 'same_source' | 'guess';

export type Trace = {
  material: Material;
  kind: TraceKind;
  /** The shared run, for `seen`. Null for a guess — there is no phrase to show. */
  phrase: string | null;
  /** Why a guess was made, in the product's own words. */
  why: string | null;
};

/** Distinct vocabulary overlap below which nothing is even guessed at. */
export const MIN_GUESS_OVERLAP = 3;
/** How many ranked traces to keep. The interface shows fewer. */
export const MAX_TRACES = 6;

export type TracesInput = {
  /** The Line in focus, oldest first. */
  line: Material[];
  /** Everything else the record holds. */
  material: Material[];
  /** `fragmentId -> relatedId -> judgement`, from `trace_judgements`. */
  judgements?: Record<string, 'confirmed' | 'rejected'> | null;
  includeGuesses?: boolean;
};

const rank: Record<TraceKind, number> = { seen: 0, same_source: 1, guess: 2 };

/** Resumable exact scan. Each step prepares one thought or checks one pair of passages. */
export function* scanTraces({ line, material, judgements = null, includeGuesses = true }: TracesInput):
  Generator<void, Trace[], unknown> {
  if (line.length === 0) return [];
  const inLine = new Set<string>();
  const lineTokens: Token[][] = [];
  const lineUrlKeys = new Set<string>();
  for (const m of line) {
    inLine.add(m.id);
    lineTokens.push(tokens(displayText(m)));
    if (m.urlKey) lineUrlKeys.add(m.urlKey);
    yield;
  }

  const out: Trace[] = [];
  const seenText = new Set<string>();

  function keep(trace: Trace) {
    // Keep only the best results. In an exact tie, the original input order wins.
    const index = out.findIndex((other) => rank[trace.kind] < rank[other.kind] ||
      (trace.kind === other.kind && trace.material.at > other.material.at));
    if (index >= 0) out.splice(index, 0, trace);
    else if (out.length < MAX_TRACES) out.push(trace);
    if (out.length > MAX_TRACES) out.pop();
  }

  for (const candidate of material) {
    yield;
    if (inLine.has(candidate.id)) continue;
    if (candidate.removedAt !== null) continue;
    if (judgements?.[candidate.id] === 'rejected') continue;

    // The same words twice in the record are one trace, not two.
    const text = displayText(candidate);
    const key = text.toLowerCase();
    if (key && seenText.has(key)) continue;
    if (key) seenText.add(key);

    // Having met the same source is observed, not inferred — it outranks language.
    if (isEncounter(candidate) && candidate.urlKey && lineUrlKeys.has(candidate.urlKey)) {
      keep({
        material: candidate,
        kind: 'same_source',
        phrase: null,
        why: candidate.domain ? `the same source · ${candidate.domain}` : 'the same source',
      });
      continue;
    }

    const tc = tokens(text);
    if (tc.length < 3) continue;

    let run: ReturnType<typeof sharedRun> = null;
    let count = 0;
    for (const t of lineTokens) {
      yield;
      const r = sharedRun(tc, t);
      if (r && (!run || r.len > run.len)) run = r;
      if (includeGuesses) count = Math.max(count, sharedCount(tc, t));
    }

    if (run) {
      keep({ material: candidate, kind: 'seen', phrase: run.a, why: null });
    } else if (count >= MIN_GUESS_OVERLAP) {
      keep({
        material: candidate,
        kind: 'guess',
        phrase: null,
        why: `${count} shared words, no shared phrase`,
      });
    }
  }

  return out;
}

export function traces(input: TracesInput): Trace[] {
  const scan = scanTraces(input);
  for (;;) {
    const step = scan.next();
    if (step.done) return step.value;
  }
}

/** `traces · 2 seen, 1 guessed` — the header, which always states the mix. */
export function tracesHeading(list: Trace[]): string {
  const seen = list.filter((t) => t.kind === 'seen' || t.kind === 'same_source').length;
  const guessed = list.filter((t) => t.kind === 'guess').length;
  return `traces · ${seen} seen, ${guessed} guessed`;
}
