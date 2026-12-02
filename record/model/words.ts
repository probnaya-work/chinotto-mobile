/**
 * The word matching every evidence-backed thing in the Record rests on.
 *
 * Based on the prototype's word model, with Unicode words preserved. Traces, Returns and
 * the continuation offer quote real words back to a person, so this is where "the same
 * words" is defined — and it has to mean
 * the same thing on both devices, or the two would disagree about why something came back.
 *
 * Nothing here is clever. It is a stemmer, a stop list and a longest-shared-run search, and
 * that is deliberate: a Return states its reason by quoting, so the matcher must produce
 * something quotable rather than a score.
 */

const STOP = new Set(
  "the a an and or but of to in on at for with is are was were be been it its this that these those i me my we you your he she they them his her our their as by from not no so if then than too very just about into over under again there here what which who whom when where why how do does did done have has had having um uh ok okay i'm i've it's that's don't".split(
    ' '
  )
);

// Common function words must not become evidence merely because Unicode now preserves them.
for (const word of (
  'и или но в на за от до по из к с у не нет да я мы ты вы он она они это ' +
  'как что где когда уже ещё был была было были есть для при без его её их ' +
  'o os as e ou mas de do da dos das em no na nos nas ao aos para por com ' +
  'que como quando onde se não sim eu tu ele ela nós vocês eles elas um uma ' +
  'uns umas é são foi ser estar mais muito minha meu sua seu'
).split(' ')) STOP.add(word);

/**
 * Crude, order-dependent suffix stripping. Ported exactly, including the length guards: the
 * guards are what stop it turning short words into single letters that then match everything.
 */
export function stem(word: string): string {
  let s = word.replace(/’/g, "'").replace(/'s$/, '');
  // The inherited suffix rules are English. Applying them to other scripts corrupts words.
  if (!/^[a-z']+$/.test(s)) return s;
  if (s.length > 5) s = s.replace(/ing$/, '');
  s = s.replace(/(edly|ed|es|ly)$/, '');
  if (s.length > 3) s = s.replace(/s$/, '');
  if (s.length > 4) s = s.replace(/e$/, '');
  return s;
}

export type Token = { w: string; s: string };
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}’']*/gu;

/**
 * Up to 160 tokens. The cap is the prototype's and it matters at scale: a 10 000-word
 * fragment would otherwise make every comparison against it quadratic in its length.
 */
export const tokens = (text: string | null | undefined): Token[] =>
  (String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .match(WORD) ?? [])
    .slice(0, 160)
    .map((w) => ({ w, s: stem(w) }));

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type SharedRun = {
  len: number;
  /** The run as it appears in the first text — what gets quoted and highlighted. */
  a: string;
  /** The same run as it appears in the second. */
  b: string;
};

/**
 * The longest run of consecutive stem-equal tokens shared by two texts.
 *
 * A run only counts when it carries at least two words that are neither stop words nor
 * two-letter fragments, OR when it is four or more tokens long. That is the line between
 * "these two moments share language" and "these two moments both contain the word 'the'".
 */
export function sharedRun(ta: Token[], tb: Token[]): SharedRun | null {
  if (ta.length < 2 || tb.length < 2) return null;
  let bestLen = 0;
  let endA = 0;
  let endB = 0;
  const m = tb.length;
  let prev = new Array<number>(m + 1).fill(0);
  let cur = new Array<number>(m + 1).fill(0);
  const substantive = [0];

  for (let i = 1; i <= ta.length; i += 1) {
    const token = ta[i - 1];
    substantive[i] = substantive[i - 1] + Number(substantiveToken(token));
    for (let j = 1; j <= m; j += 1) {
      const length = token.s.length > 1 && token.s === tb[j - 1].s ? prev[j - 1] + 1 : 0;
      cur[j] = length;
      if (length >= 2 && length > bestLen &&
        (length >= 4 || substantive[i] - substantive[i - length] >= 2)) {
        bestLen = length;
        endA = i;
        endB = j;
      }
    }
    // Keep the original row-major tie order and reuse storage between rows.
    const swap = prev;
    prev = cur;
    cur = swap;
  }
  if (bestLen === 0) return null;
  return {
    len: bestLen,
    a: ta.slice(endA - bestLen, endA).map((token) => token.w).join(' '),
    b: tb.slice(endB - bestLen, endB).map((token) => token.w).join(' '),
  };
}

/** How many distinct substantial stems the second text shares with the first. */
export function sharedCount(ta: Token[], tb: Token[]): number {
  const A = new Set(ta.filter(substantiveToken).map((t) => t.s));
  let n = 0;
  const seen = new Set<string>();
  for (const t of tb) {
    if (substantiveToken(t) && A.has(t.s) && !seen.has(t.s)) {
      seen.add(t.s);
      n += 1;
    }
  }
  return n;
}

export const substantiveToken = (token: Token): boolean => token.w.length > 2 && !STOP.has(token.w);

export type TextPart = {
  t: string;
  /** Matched — drawn with the highlight wash. */
  m: boolean;
  /** Not matched. Both flags are carried because the template branches on each. */
  n: boolean;
};

/** Mark complete words without normalizing any of the displayed source text. */
export function wordParts(source: string, words: ReadonlySet<string>): TextPart[] {
  const result: TextPart[] = [];
  let end = 0;
  for (const match of source.matchAll(WORD)) {
    const word = match[0];
    if (!words.has(word.normalize('NFC').toLowerCase())) continue;
    if (match.index > end) result.push({ t: source.slice(end, match.index), m: false, n: true });
    result.push({ t: word, m: true, n: false });
    end = match.index + word.length;
  }
  if (end < source.length) result.push({ t: source.slice(end), m: false, n: true });
  return result;
}

/**
 * Splits `text` around every occurrence of any phrase, so the interface can highlight the
 * actual matched words rather than re-searching in the view.
 *
 * Phrases are matched loosely across whitespace and punctuation, because the run came from
 * stems and the text it is being highlighted in is the original wording.
 */
export function parts(text: string | null | undefined, phrases?: (string | null)[]): TextPart[] {
  const source = String(text ?? '');
  if (!source) return [{ t: '', m: false, n: true }];

  const ps = (phrases ?? []).filter((p): p is string => Boolean(p && p.trim()));
  if (!ps.length) return [{ t: source, m: false, n: true }];

  const re = new RegExp(
    ps.map((p) => p.trim().split(/\s+/).map(esc).join('[\\s\\p{P}\\p{S}]+')).join('|'),
    'giu'
  );

  const out: TextPart[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    if (!m[0].length) {
      re.lastIndex += 1;
      continue;
    }
    if (m.index > last) out.push({ t: source.slice(last, m.index), m: false, n: true });
    out.push({ t: m[0], m: true, n: false });
    last = m.index + m[0].length;
  }
  if (last < source.length) out.push({ t: source.slice(last), m: false, n: true });
  return out;
}

/**
 * A window of `text` around `phrase`, for a trace row that must show the shared words in
 * context without carrying a whole paragraph.
 */
export function snippet(text: string, phrase: string): string {
  const re = new RegExp(
    phrase
      .trim()
      .split(/\s+/)
      .map(esc)
      .join('[\\s\\p{P}\\p{S}]+'),
    'iu'
  );
  const m = text.match(re);
  if (!m || m.index === undefined) return text.slice(0, 90);

  let a = Math.max(0, m.index - 20);
  let b = Math.min(text.length, m.index + m[0].length + 30);
  if (a > 0) a = text.indexOf(' ', a) + 1;
  if (b < text.length) b = text.lastIndexOf(' ', b);
  return `${a > 0 ? '…' : ''}${text.slice(a, b)}${b < text.length ? '…' : ''}`;
}
