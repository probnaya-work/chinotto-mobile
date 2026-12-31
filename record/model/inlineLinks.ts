/** Labelled links travel in the existing body string, including older sync/share clients. */
export type LinkedRun = { text: string; href?: string; start: number };

export function webLink(value: string): string | null {
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password ? value : null;
  } catch { return null; }
}

export function inlineLinks(source: string): LinkedRun[] {
  const runs: LinkedRun[] = [];
  // Labels escape their brackets/backslashes; parentheses in destinations are percent-encoded.
  const pattern = /\[((?:\\[\\\[\]]|[^\]\\\n])+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>]+/gi;
  let end = 0;
  for (const match of source.matchAll(pattern)) {
    const start = match.index!;
    if (start > end) runs.push({ text: source.slice(end, start), start: end });
    const labelled = match[1] !== undefined;
    let raw = labelled ? match[2] : match[0];
    if (!labelled) {
      raw = raw.replace(/[.,!?;:]+$/, '');
      while (raw.endsWith(')') && (raw.match(/\)/g)?.length ?? 0) > (raw.match(/\(/g)?.length ?? 0)) raw = raw.slice(0, -1);
      raw = raw.replace(/[\]}]+$/, '');
    }
    const href = webLink(raw);
    const length = labelled ? match[0].length : raw.length;
    const text = labelled && href ? match[1].replace(/\\([\\\[\]])/g, '$1') : source.slice(start, start + length);
    runs.push({ text, ...(href ? { href } : {}), start: start + (labelled && href ? 1 : 0) });
    end = start + length;
  }
  if (end < source.length) runs.push({ text: source.slice(end), start: end });
  return runs;
}

export const readableLinkedText = (source: string): string => inlineLinks(source).map(run => run.text).join('');

