/**
 * Text with the matched words shown as matched.
 *
 * Everywhere the record claims a connection — a Return's reason, a trace, a Find result — it
 * highlights the words the claim rests on, inside the wording as it was actually written.
 * That is what makes the claim checkable rather than asserted, so the highlight is not
 * decoration and this component is not optional.
 */

import { useRecordTheme } from './appearance';
import React from 'react';
import { Alert, Linking, Text, type TextProps, type TextStyle } from 'react-native';

import type { TextPart } from '../model/words';
import { inlineLinks } from '../model/inlineLinks';

export type MarkedProps = TextProps & {
  parts: TextPart[];
  style?: TextStyle | TextStyle[];
  /** The quieter wash used inside a trace row. */
  quiet?: boolean;
  /**
   * Matched text lifts ABOVE material, whatever tier surrounds it — that is what makes a
   * highlight raise readability rather than merely tint the words.
   */
  matchColor?: string;
};

export function Marked({ parts, style, quiet, matchColor, ...rest }: MarkedProps) {
  const { evidence, wash, agency } = useRecordTheme();
  let offset = 0;
  const spans = parts.map(part => {
    const span = { ...part, start: offset, end: offset + part.t.length };
    offset = span.end;
    return span;
  });
  const runs = inlineLinks(parts.map(part => part.t).join(''));

  return (
    <Text style={style} {...rest}>
      {runs.map((run, i) => {
        const marked = spans.some(span => span.m && span.start < run.start + run.text.length && span.end > run.start);
        if (run.href) return <Text key={i} accessibilityRole="link" accessibilityLabel={run.text}
          onPress={event => {
            event.stopPropagation();
            void Linking.openURL(run.href!).catch(() => Alert.alert('Could not open this link', run.href));
          }} style={{ color: agency.ink, textDecorationLine: 'underline',
            ...(marked ? { backgroundColor: quiet ? wash.matchTrace : wash.match } : {}) }}>{run.text}</Text>;
        // Keep word-level evidence highlighting on text surrounding links.
        return spans.filter(span => span.start < run.start + run.text.length && span.end > run.start).map((part, j) =>
        part.m ? (
          <Text
            // Parts are positional within one string; the index is the only stable identity
            // they have, and the list is rebuilt whenever the string or phrase changes.
            key={`${i}:${j}`}
            style={{
              backgroundColor: quiet ? wash.matchTrace : wash.match,
              color: matchColor ?? evidence.ink,
            }}
          >
            {part.t.slice(Math.max(0, run.start - part.start), Math.min(part.t.length, run.start + run.text.length - part.start))}
          </Text>
        ) : (
          <Text key={`${i}:${j}`}>{part.t.slice(Math.max(0, run.start - part.start), Math.min(part.t.length, run.start + run.text.length - part.start))}</Text>
        )
      ); })}
    </Text>
  );
}
