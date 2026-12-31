/**
 * A moment in the record.
 *
 * Two shapes, both here because they are the same row seen from different distances:
 *
 *   * **D0** — full size, up to four lines, and the only tier you can act on in place. One
 *     tap selects it and opens an inline verb row; a second tap opens it.
 *   * **D1–D4** — compact, clamped, and a single tap opens focus. There is nothing to act on
 *     at a distance: you go to the moment first.
 *
 * The verb row is inline, under the text, and never a popover or a sheet. The prototype is
 * explicit about that, and it matters: a popover would cover the material you are deciding
 * about.
 */

import { useRecordTheme } from './appearance';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';

import { useReadingScale } from './RecordDepth';
import { Marked } from './Marked';
import { bandGap, momentMinHeight, tierClamp, tierTextStyle, voiceChip } from './tiers';
import { VoiceChip } from './VoiceChip';
import { face, type } from './type';
import type { Tier } from '../model/bands';
import {
  displayText,
  firstLine,
  hasNoWordsYet,
  isBlank,
  isQuoteOnly,
  isVoice,
  paragraphCount,
  type Material,
} from '../model/material';
import { fmtDur, monthLabel } from '../model/time';
import { parts, type TextPart } from '../model/words';

export type MomentRowProps = {
  material: Material;
  tier: Tier;
  gap: number;
  focusOffset?: number;
  adjacent?: boolean;
  reducedMotion?: boolean;
  /** Phrases to highlight — a Find query, or a Return's matched run. */
  highlight?: (string | null)[];
  /** D0 only. */
  selected?: boolean;
  /** The thought at the current reading position. */
  focused?: boolean;
  /** D0 only: the twelve seconds after it landed. */
  justSaved?: boolean;
  editSecondsLeft?: number;
  continuationOffer?: { text: string } | null;
  /** How long this moment's Line is, when it is part of one. */
  lineLength?: number;
  lineStartedAt?: number;
  now: number;
  playing?: boolean;

  onTap: () => void;
  onPlay?: () => void;
  onContinue?: () => void;
  onHold?: () => void;
  onCorrect?: () => void;
  onRemove?: () => void;
  onAcceptContinuation?: () => void;
  onRejectContinuation?: () => void;
  held?: boolean;
};

/** `theatlantic.com · shared, no words yet` — what arrived, and what has not. */
function encounterMeta(material: Material): string | null {
  if (!material.url) return null;
  const domain = material.domain ?? 'a link';
  if (!hasNoWordsYet(material)) return domain;
  const shared = material.sourceApp === 'share' || material.method === 'shared' ? 'shared, ' : '';
  // Enrichment is derived and allowed to fail. When it has, the row says so rather than
  // leaving a blank where a title would be.
  if (material.enrichmentState === 'failed') return `${domain} · ${shared}no title`;
  if (material.enrichmentState === 'pending' && !material.title) {
    return `${domain} · ${shared}no words yet`;
  }
  return `${domain} · ${shared}no words yet`;
}

function metaFor(
  material: Material,
  lineLength: number | undefined,
  lineStartedAt: number | undefined,
  now: number
): string | null {
  const bits: string[] = [];
  const encounter = encounterMeta(material);
  if (encounter) bits.push(encounter);
  else if (lineLength && lineLength > 1 && lineStartedAt !== undefined) {
    bits.push(`↳ a line · ${lineLength} thoughts · since ${monthLabel(lineStartedAt, now, true)}`);
  }
  const paragraphs = paragraphCount(material);
  if (paragraphs > 1) bits.push(`${paragraphs - 1} more paragraphs`);
  return bits.length ? bits.join(' · ') : null;
}

function bodyParts(material: Material, tier: Tier, highlight?: (string | null)[]): TextPart[] {
  const text = displayText(material);
  // D0 shows the first paragraph and says how many more there are; the compact tiers
  // flatten newlines so a multi-paragraph moment is still one line.
  const shown = tier === 0 ? text.split(/\n\n+/)[0] : text.replace(/\n+/g, ' ');
  return parts(shown, highlight);
}

// The text can move as focus changes. Keep the button and the list layout still.
function MomentTarget({ offset = 0, onPress, style, children }: {
  offset?: number;
  onPress: () => void;
  style: ViewStyle;
  children: React.ReactNode;
}) {
  const translateY = useRef(new Animated.Value(offset)).current;
  useEffect(() => {
    const animation = Animated.spring(translateY, {
      toValue: offset, damping: 24, stiffness: 190, mass: 0.65,
      overshootClamping: true, useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [translateY, offset]);

  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={style}>
      <Animated.View style={{ transform: [{ translateY }] }}>{children}</Animated.View>
    </Pressable>
  );
}

// Measure at full size once. Only the words recede, so scrolling never changes
// line breaks, target boundaries, voice controls or the size of the byline.
function RecentWords({ scale, base, children }: {
  scale: number; base: number; children: React.ReactNode;
}) {
  const depth = useReadingScale(base);
  const size = useRef(new Animated.Value(scale)).current;
  const visualSize = useMemo(() => depth ? Animated.multiply(size, depth) : size, [size, depth]);
  useEffect(() => {
    const animation = Animated.timing(size, { toValue: scale, duration: 160, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [scale, size]);

  return (
    <Animated.View style={{ transformOrigin: 'left center', transform: [{ scale: visualSize }] }}>
      {children}
    </Animated.View>
  );
}

export function MomentRow(props: MomentRowProps) {
  const palette = useRecordTheme();
  const { ink, agency, rule, wash } = palette;
  const { fontScale } = useWindowDimensions();
  const metaStyle = type({ size: 12, width: 90, lineHeight: 1.3, color: ink.meta });

  const { material, tier, gap, now } = props;
  const compact = tier > 0;
  const voice = isVoice(material);
  const quote = isQuoteOnly(material);
  const borrowed = hasNoWordsYet(material);

  const prominent = props.focused || props.selected;
  const textStyle = tierTextStyle(tier, {
    voice,
    palette,
    fontScale,
    borrowedWords: borrowed,
    focused: prominent,
    adjacent: props.adjacent,
  });
  const meta = compact ? null : metaFor(material, props.lineLength, props.lineStartedAt, now);

  // A recording whose reading does not exist yet, or failed. Saying which is the whole
  // point: the audio is safe either way, and a blank row would imply the opposite.
  const wordless = voice && isBlank(material.body);

  const body = wordless ? (
    <Text
      style={type({ size: 13, width: 94, lineHeight: 1.35,
        color: prominent ? palette.focused[3] : ink.meta })}
    >
      {material.transcriptState === 'failed'
        ? material.audioMissing
          ? 'audio missing · no transcript'
          : material.audioIncomplete ? 'partial audio kept · no transcript' : 'audio kept · no transcript'
        : 'preparing transcript…'}
    </Text>
  ) : (
    <Marked
      parts={bodyParts(material, tier, props.highlight)}
      style={[
        textStyle,
        // The just-saved underline: still yours to change, and it shows.
        props.justSaved ? { textDecorationLine: 'underline', textDecorationColor: ink.meta } : null,
      ].filter(Boolean) as never}
      numberOfLines={tierClamp(tier, props.selected, fontScale)}
    />
  );

  const scale = prominent || compact ? 1 : props.adjacent ? 19.5 / 21 : 18 / 21;
  const recentBody = tier > 1 || wordless || fontScale > 1 || props.reducedMotion
    ? body
    : <RecentWords scale={scale} base={prominent ? 0 : compact ? 17 : 18}>{body}</RecentWords>;

  const byline = material.receivedFrom ? (
    <Text style={[type({ size: 12, width: 94, italic: true, color: palette.LIVE }), { marginTop: 2 }]}>
      {`from ${material.receivedFrom}`}
    </Text>
  ) : null;
  const targetStyle: ViewStyle = {
    minHeight: momentMinHeight,
    justifyContent: 'center',
    paddingVertical: bandGap(tier) / 2,
  };
  const marginBottom = Math.max(0, gap - bandGap(tier));
  if (compact) {
    return (
      <MomentTarget offset={props.focusOffset} onPress={props.onTap} style={{ ...targetStyle, marginBottom }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          {voice ? (
            <VoiceChip
              seconds={Math.round((material.durationMs ?? 0) / 1000)}
              missing={Boolean(material.audioMissing)}
              spec={voiceChip.compact}
            />
          ) : null}
          <View style={{ flex: 1 }}>{recentBody}{byline}</View>
        </View>
      </MomentTarget>
    );
  }

  return (
    <View style={{ marginBottom }}>
      <MomentTarget
        offset={props.focusOffset}
        onPress={props.onTap}
        style={
          props.selected
            ? {
                minHeight: 48,
                backgroundColor: wash.selected,
                // The wash bleeds past the text to the frame's edge, so a selected row reads
                // as a band of the surface rather than as a highlighted paragraph.
                marginHorizontal: -16,
                paddingHorizontal: 16,
                paddingVertical: 12,
              }
            : targetStyle
        }
      >
        {quote ? (
          <Text
            style={[
              type({ size: 16, width: 100, lineHeight: 1.35, color: ink.far }),
              {
                paddingLeft: 12,
                borderLeftWidth: 2,
                borderLeftColor: rule.line,
                marginBottom: 8,
              },
            ]}
          >
            {`“${material.selectedText}”`}
          </Text>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          {voice ? (
            <VoiceChip
              seconds={Math.round((material.durationMs ?? 0) / 1000)}
              missing={Boolean(material.audioMissing)}
              playing={props.playing}
              spec={voiceChip.d0}
              onPlay={props.onPlay}
            />
          ) : null}
          <View style={{ flex: 1 }}>{recentBody}{byline}</View>
        </View>

        {meta ? <Text style={[metaStyle, { marginTop: 4 }]}>{meta}</Text> : null}

        {voice && material.audioMissing && !isBlank(material.body) ? (
          <Text style={[metaStyle, { marginTop: 4 }]}>
            the audio is no longer on this device · these words remain
          </Text>
        ) : null}

        {voice && material.audioIncomplete && !material.audioMissing ? (
          <Text style={[metaStyle, { marginTop: 4 }]}>recording incomplete · saved audio may be partial</Text>
        ) : null}

        {props.justSaved ? (
          <Text style={[metaStyle, { marginTop: 6, lineHeight: 18 }]}>
            {`still yours to change · ${props.editSecondsLeft ?? 0}s`}
            {props.continuationOffer ? (
              <Text>
                {' · continues '}
                <Text style={{ color: ink.quoted }}>{`“${props.continuationOffer.text}”`}</Text>
                {'? '}
                <Text onPress={props.onAcceptContinuation} style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}>
                  yes
                </Text>
                {' · '}
                <Text onPress={props.onRejectContinuation}>no</Text>
              </Text>
            ) : null}
          </Text>
        ) : null}
      </MomentTarget>

      {props.selected ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
          <Verb label="continue" filled onPress={props.onContinue} />
          <Verb label={props.held ? 'release' : 'hold'} onPress={props.onHold} />
          <Verb label="correct" onPress={props.onCorrect} />
          <Verb label="×" narrow quiet onPress={props.onRemove} />
        </View>
      ) : null}
    </View>
  );
}

/** A 44pt target, which is the smallest thing a thumb should be asked to hit. */
function Verb({
  label,
  filled,
  narrow,
  quiet,
  onPress,
}: {
  label: string;
  filled?: boolean;
  narrow?: boolean;
  quiet?: boolean;
  onPress?: () => void;
}) {
  const { ink, agency } = useRecordTheme();
  const { fontScale } = useWindowDimensions();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label === '×' ? 'remove' : label}
      style={{
        flexGrow: narrow ? 0 : 1,
        flexBasis: narrow ? undefined : 80 * fontScale,
        width: narrow ? 44 : undefined,
        minHeight: 44,
        paddingVertical: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: filled ? agency.ink : 'transparent',
        borderWidth: filled ? 0 : 1,
        borderColor: ink.faint,
      }}
    >
      <Text
        style={{
          fontFamily: face(92, { weight: agency.weight }),
          fontSize: 15,
          color: filled ? agency.ground : quiet ? ink.meta : agency.ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Kept present, above the record, with a rail and a way out. */
export function HeldRow({
  material,
  onOpen,
  onRelease,
  dayLabel,
}: {
  material: Material;
  onOpen: () => void;
  onRelease: () => void;
  /** When it was captured, in the record's own words — `today`, `12 mar`. */
  dayLabel: string;
}) {
  const { ink, agency, rule } = useRecordTheme();

  return (
    <View style={{ position: 'relative', paddingLeft: 14, marginBottom: 18 }}>
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: 2,
          bottom: 2,
          width: 2,
          backgroundColor: rule.line,
        }}
      />
      <Text
        onPress={onOpen}
        style={type({ size: 16, width: 100, lineHeight: 1.3, color: ink.near })}
      >
        {firstLine(material)}
      </Text>
      <Text style={[type({ size: 11, width: 90, color: ink.meta }), { marginTop: 2 }]}>
        {`held · from ${dayLabel} · `}
        <Text onPress={onRelease} style={{ color: agency.quiet, fontFamily: face(90, { weight: agency.weight }) }}>
          release
        </Text>
      </Text>
    </View>
  );
}
