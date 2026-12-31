/**
 * The edge: where capture happens, and the only permanently present part of the app.
 *
 * Three states share one row, because they are one thing:
 *
 *   * **idle** — a 3pt caret standing in for the field, and the press-to-speak circle.
 *   * **typing** — the field, and a send button where the circle was.
 *   * **speaking** — the record recedes behind a veil, the real microphone level, live
 *     transcript and elapsed time come up. Release keeps it; sliding up locks it.
 *
 * Above them, the quiet notices stack: microphone, undo, sync, update. None of them is a
 * dialog, none of them blocks, and none of them survives being ignored.
 *
 * The capture field is cleared **before** anything else happens on submit, which is the one
 * ordering rule the prototype states outright: capture cannot fail, so it must not appear to
 * wait for anything.
 */

import { useRecordTheme } from './appearance';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
  useWindowDimensions,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';

import { edge, motion } from './tokens';
import { LinkedTextInput } from './LinkedTextInput';
import { face, type } from './type';
import { fmtDur } from '../model/time';
import { QUIET_WAVEFORM, type RecordingMeter } from '../recording-meter';

/** The field's own breathing room, above and below the words. */
const FIELD_PADDING_Y = 14;
const MIC_LOCK_DISTANCE = 32;
const MIC_TAP_MS = 260;
const VOICE_EASE = Easing.bezier(...motion.bezier);

function voiceMotion(value: Animated.Value, toValue: number, duration: number) {
  return Animated.timing(value, {
    toValue, duration, easing: VOICE_EASE, useNativeDriver: true, isInteraction: false,
  });
}

type MicGesture = {
  kind: 'record' | 'stop';
  startedAt: number;
  startY: number;
  locked: boolean;
};

export type EdgeNotice =
  | { kind: 'mic'; text: string; action?: string; onAction?: () => void }
  | { kind: 'held' | 'reminder' | 'capture'; text: string }
  | { kind: 'undo'; text: string; secondsLeft: number; onUndo: () => void }
  | { kind: 'sync'; text: string; urgent: boolean; onOpen: () => void }
  | { kind: 'update'; version: string; onUpdate: () => void; onLater: () => void };

export type VoiceCaptureDisplayState = {
  phase: 'starting' | 'listening' | 'saving' | 'discarding';
  seconds: number;
  transcript: string;
  meter?: RecordingMeter;
};

export type EdgeProps = {
  input: string;
  accessibilityHidden?: boolean;
  captureOnly?: boolean;
  saving?: boolean;
  onChangeInput: (text: string) => void;
  onSubmit: () => void;
  inputRef?: React.RefObject<TextInputInstance | null>;

  /** True while the field has focus; the caret hides when it does. */
  focused: boolean;
  onFocus: () => void;
  onBlur: () => void;
  onPressCaret: () => void;

  /** Standing somewhere: the field is replaced by the way back. */
  anchored: boolean;
  onClearAnchor: () => void;

  /** Find: the count of literal matches actually shown in the record. */
  findSummary: string | null;
  onFind?: () => void;
  onLeaveFind?: () => void;

  recording: VoiceCaptureDisplayState | null;
  /**
   * Whether this phone can listen at all. Where it cannot, the circle is not drawn: a circle
   * that never records is a promise the edge cannot keep. Defaults to true.
   */
  voice?: boolean;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onCancelRecording: () => void;

  notices: EdgeNotice[];

  /**
   * How far the keyboard has raised the bottom of the usable surface.
   *
   * The edge sits on top of it rather than behind it. This is the same edge either way —
   * it has simply been given a different floor.
   */
  keyboardInset: Animated.Value;

  /**
   * How tall the edge actually is, reported whenever that changes.
   *
   * The record reserves this much above the keyboard. It has to be measured rather than
   * assumed: the edge is one row when it is idle, taller with every notice stacked over it,
   * and taller again as the field grows with the words in it. A constant reserved the
   * height of the quietest case and the edge — opaque, and in front — covered the newest
   * material in every other one.
   */
  onHeightChange?: (height: number) => void;
};



export function Edge(props: EdgeProps) {
  const { ink, agency, SURFACE } = useRecordTheme();

  const reportedHeight = useRef(0);
  const micGesture = useRef<MicGesture | null>(null);
  const [micHeld, setMicHeld] = useState(false);
  const [micLocked, setMicLocked] = useState(false);
  const recording = props.recording !== null;
  const reducedMotion = useReducedMotion();
  const veil = useRef(new Animated.Value(0)).current;
  const micDisabled =
    props.recording?.phase === 'saving' || props.recording?.phase === 'discarding';
  const showCaret = !props.input && !props.focused && !props.anchored && !recording;
  const showSend = Boolean(props.input) && (props.captureOnly || !props.input.startsWith('/')) && !props.anchored;
  const showMic = props.voice !== false && !props.input && !props.anchored;

  useEffect(() => {
    if (recording) return;
    setMicHeld(false);
    setMicLocked(false);
  }, [recording]);

  useEffect(() => {
    const target = recording ? 1 : 0;
    if (reducedMotion) {
      veil.setValue(target);
      return;
    }
    const transition = voiceMotion(veil, target, 150);
    transition.start();
    return () => transition.stop();
  }, [recording, reducedMotion, veil]);

  const beginMicGesture = (pageY: number) => {
    if (micDisabled) return;
    if (recording) {
      micGesture.current = {
        kind: 'stop',
        startedAt: Date.now(),
        startY: pageY,
        locked: true,
      };
      return;
    }

    micGesture.current = {
      kind: 'record',
      startedAt: Date.now(),
      startY: pageY,
      locked: false,
    };
    setMicHeld(true);
    setMicLocked(false);
    props.onStartRecording();
  };

  const moveMicGesture = (pageY: number) => {
    const gesture = micGesture.current;
    if (!gesture || gesture.kind !== 'record' || gesture.locked) return;
    if (gesture.startY - pageY < MIC_LOCK_DISTANCE) return;
    gesture.locked = true;
    setMicHeld(false);
    setMicLocked(true);
  };

  const finishMicGesture = () => {
    const gesture = micGesture.current;
    if (!gesture) return;

    if (gesture.kind === 'stop') {
      props.onStopRecording();
    } else if (gesture.locked || Date.now() - gesture.startedAt < MIC_TAP_MS) {
      // A quick tap keeps the earlier toggle behaviour. A deliberate upward slide reaches
      // the same locked state without requiring the finger to leave the circle.
      setMicHeld(false);
      setMicLocked(true);
    } else {
      setMicHeld(false);
      props.onStopRecording();
    }

    micGesture.current = null;
  };

  const activateMic = () => {
    // The responder captures physical touch before the inner Pressable. `onPress` therefore
    // remains an independent path for VoiceOver, TalkBack, keyboards, and test harnesses.
    if (recording) {
      props.onStopRecording();
    } else {
      setMicLocked(true);
      props.onStartRecording();
    }
  };

  const discardRecording = () => {
    setMicHeld(false);
    setMicLocked(false);
    micGesture.current = null;
    props.onCancelRecording();
  };

  const endMicGesture = (event: GestureResponderEvent) => {
    // A fast flick may coalesce its move events. The final position still gets a chance to
    // cross the lock threshold before release is interpreted.
    moveMicGesture(event.nativeEvent.pageY);
    finishMicGesture();
  };

  return (
    <>
      {props.voice !== false ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', top: 54, right: 0, bottom: 0, left: 0, zIndex: 1,
          backgroundColor: SURFACE,
          opacity: veil,
        }} />
      ) : null}
      {props.recording ? (
        <SpeakingVeil recording={props.recording} micHeld={micHeld} micLocked={micLocked}
          reducedMotion={reducedMotion} opacity={veil} />
      ) : null}

      <Animated.View
        testID="edge"
        accessibilityElementsHidden={props.accessibilityHidden}
        importantForAccessibility={props.accessibilityHidden ? 'no-hide-descendants' : 'auto'}
        onLayout={(e) => {
          const height = e.nativeEvent.layout.height;
          // Sub-pixel churn is not a change anybody can see, and passing it on would
          // re-render the record on every keystroke that does not move a line.
          if (Math.abs(height - reportedHeight.current) < 0.5) return;
          reportedHeight.current = height;
          props.onHeightChange?.(height);
        }}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: props.keyboardInset,
          paddingTop: edge.paddingTop,
          // The home-indicator gutter is the keyboard's job once the keyboard is there, so
          // the edge stops reserving it and sits directly on the keyboard instead.
          paddingBottom: props.keyboardInset.interpolate({
            inputRange: [0, 1],
            outputRange: [edge.paddingBottom, edge.paddingBottom - 1],
            extrapolate: 'clamp',
          }),
          paddingHorizontal: 24,
          // RecordMist draws the continuous frosted background behind this layer.
          backgroundColor: props.captureOnly ? SURFACE : 'transparent',
          zIndex: 2,
        }}
      >
        {props.notices.length && !recording && !props.anchored ? (
          <View style={{ gap: 8, marginBottom: 10 }}>
            {props.notices.map((n) => (
              <Notice key={n.kind} notice={n} />
            ))}
          </View>
        ) : null}

        {!recording && !props.anchored && props.onFind ? (
          <View style={{ alignItems: 'flex-end' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={props.input.startsWith('/') ? 'back to capture' : 'Find in the Record'}
              onPress={props.input.startsWith('/') ? props.onLeaveFind : props.onFind}
              style={{ minHeight: 44, minWidth: 88, alignItems: 'flex-end', justifyContent: 'center' }}
            >
              <Text style={type({ size: 13, width: 90, color: agency.quiet })}>
                {props.input.startsWith('/') ? '‹ capture' : 'find /'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 14,
            minHeight: edge.minHeight,
          }}
        >
          {recording ? (
            <View style={{ flex: 1, alignItems: 'flex-start', justifyContent: 'flex-end' }}>
              {props.recording?.phase === 'starting' || props.recording?.phase === 'listening' ? (
                <Pressable
                  onPress={discardRecording}
                  accessibilityRole="button"
                  accessibilityLabel="discard recording"
                  hitSlop={12}
                  style={{ paddingVertical: 14, paddingRight: 12 }}
                >
                  <Text style={type({ size: 13, width: 90, color: ink.meta })}>discard</Text>
                </Pressable>
              ) : null}
            </View>
          ) : props.anchored ? (
            <Text
              onPress={props.onClearAnchor}
              style={[
                type({ size: 14, width: 90, color: ink.meta }),
                { flex: 1, paddingVertical: 22 },
              ]}
            >
              ▲ back to now
            </Text>
          ) : (
            <>
              {showCaret ? (
                <Pressable
                  onPress={props.onPressCaret}
                  hitSlop={12}
                  accessibilityRole="button"
                  // A 3pt line is the whole affordance, and it had no name at all.
                  accessibilityLabel="start typing"
                >
                  <View
                    style={{
                      width: edge.caretWidth,
                      height: edge.caretHeight,
                      backgroundColor: ink.ink,
                      marginBottom: 17,
                    }}
                  />
                </Pressable>
              ) : null}

              <CaptureField
                editable={!props.saving}
                value={props.input}
                onChangeText={props.onChangeInput}
                onSubmitEditing={props.onSubmit}
                onFocus={props.onFocus}
                onBlur={props.onBlur}
                ref={props.inputRef}
              />

              {props.findSummary ? (
                <View style={{ paddingBottom: 22 }}>
                  <Text style={type({ size: 12, width: 90, color: ink.meta })} numberOfLines={1}>
                    {props.findSummary}
                  </Text>
                </View>
              ) : null}

              {showSend ? (
                <Pressable
                  onPress={props.onSubmit}
                  disabled={props.saving}
                  accessibilityRole="button"
                  accessibilityLabel="leave it"
                  style={{
                    width: edge.sendSize,
                    height: edge.sendSize,
                    backgroundColor: agency.ink,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 8,
                  }}
                >
                  <Text style={{ fontFamily: face(100), fontSize: 20, color: agency.ground }}>↑</Text>
                </Pressable>
              ) : null}
            </>
          )}

          {/* One circle: hold and release, slide up to lock, or tap for the old toggle. */}
          {showMic || recording ? (
            <View
              testID="voice-gesture"
              collapsable={false}
              // This view owns the responder from touch-down to release. Unlike Pressable,
              // it keeps receiving moves after the finger leaves the circle's bounds.
              onStartShouldSetResponder={() => !micDisabled}
              onStartShouldSetResponderCapture={() => !micDisabled}
              onMoveShouldSetResponder={() => !micDisabled}
              onMoveShouldSetResponderCapture={() => !micDisabled}
              onResponderGrant={(event) => beginMicGesture(event.nativeEvent.pageY)}
              onResponderMove={(event) => moveMicGesture(event.nativeEvent.pageY)}
              onResponderRelease={endMicGesture}
              onResponderTerminate={endMicGesture}
              onResponderTerminationRequest={() => false}
            >
              <Pressable
                onPress={activateMic}
                disabled={micDisabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: micDisabled, busy: micDisabled }}
                accessibilityLabel={
                  props.recording?.phase === 'saving'
                    ? 'saving recording'
                    : props.recording?.phase === 'discarding'
                      ? 'discarding recording'
                    : recording
                      ? 'stop and save recording'
                      : 'start recording'
                }
                style={{ width: edge.micSize, height: edge.micSize, marginBottom: 4 }}
              >
                <MicFace recording={recording} finishing={micDisabled} reducedMotion={reducedMotion} />
              </Pressable>
            </View>
          ) : null}
        </View>
      </Animated.View>
    </>
  );
}

function MicFace({ recording, finishing, reducedMotion }: {
  recording: boolean;
  finishing: boolean;
  reducedMotion: boolean;
}) {
  const { agency, ink, LIVE, SURFACE } = useRecordTheme();
  const active = recording && !finishing;
  const fill = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    const target = active ? 1 : 0;
    if (reducedMotion) {
      fill.setValue(target);
      return;
    }
    const transition = voiceMotion(fill, target, 145);
    transition.start();
    return () => transition.stop();
  }, [active, fill, reducedMotion]);
  const circle = {
    position: 'absolute' as const, top: 0, left: 0,
    width: edge.micSize, height: edge.micSize, borderRadius: edge.micSize / 2,
    alignItems: 'center' as const, justifyContent: 'center' as const,
  };
  return (
    <View pointerEvents="none" style={{ flex: 1 }}>
      <View style={[circle, { borderWidth: 1.5, borderColor: finishing ? ink.meta : agency.ink }]}>
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: finishing ? ink.meta : agency.ink }} />
      </View>
      <Animated.View style={[circle, {
        backgroundColor: LIVE, opacity: fill,
        transform: [{ scale: fill.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.12] }) }],
      }]}>
        <View style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: SURFACE }} />
      </Animated.View>
    </View>
  );
}

/**
 * One line high when it is empty, and the size of its words otherwise.
 *
 * Growth is left to the platform, which measures the text properly and scrolls inside the
 * cap once there is more than fits. Emptiness is not: iOS keeps a multiline field at the
 * height it grew to when its value is cleared while it still has focus, so after a capture
 * the edge stayed eight lines tall over an empty field — opaque, at zIndex 2, sitting on top
 * of the very moment it had just taken. It only collapsed when the field lost focus.
 *
 * So the one case the platform gets wrong is the one case stated outright, and the rest is
 * left alone.
 */
const FIELD_ONE_LINE = Math.round(edge.fieldSize * 1.3) + FIELD_PADDING_Y * 2;

const CaptureField = React.forwardRef<TextInputInstance, TextInputProps>(function CaptureField(
  { value, style, ...rest },
  ref
) {
  const { ink, mode } = useRecordTheme();
  const { fontScale } = useWindowDimensions();
  return (
    <LinkedTextInput
      ref={ref}
      keyboardAppearance={mode}
      accessibilityLabel="capture"
      multiline
      // `blurOnSubmit` with `multiline` is what turns Return into submit rather than a
      // newline. A newline is still reachable from the keyboard's own key.
      blurOnSubmit={false}
      returnKeyType="done"
      submitBehavior="submit"
      spellCheck={false}
      // Autocorrection stays — it is useful. Capitalisation does not: Chinotto keeps the
      // casing somebody chose, and `dinner friday` becoming `Dinner friday` is the product
      // overruling them about their own words.
      autoCorrect
      autoCapitalize="none"
      selectionColor={ink.ink}
      value={value}
      style={[
        type({ size: edge.fieldSize, width: 100, lineHeight: 1.3, tracking: -0.01 }),
        {
          flex: 1,
          color: ink.ink,
          paddingVertical: FIELD_PADDING_Y,
          maxHeight: edge.fieldMaxHeight,
        },
        value ? null : { height: Math.ceil(FIELD_ONE_LINE * fontScale) },
        style,
      ]}
      {...rest}
    />
  );
});


/** What is being said, over a veil so the record behind it never collides with the words. */
function SpeakingVeil({
  recording,
  micHeld,
  micLocked,
  reducedMotion,
  opacity,
}: {
  recording: VoiceCaptureDisplayState;
  micHeld: boolean;
  micLocked: boolean;
  reducedMotion: boolean;
  opacity: Animated.Value;
}) {
  const { ink } = useRecordTheme();

  const status =
    recording.phase === 'starting'
      ? 'opening microphone…'
      : recording.phase === 'discarding'
        ? 'letting it go…'
      : recording.phase === 'saving'
        ? 'keeping it…'
        : recording.transcript;

  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: 24,
        right: 24,
        bottom: 130,
        gap: 16,
        zIndex: 2,
        opacity,
      }}
      pointerEvents="none"
    >
      <Text
        style={[
          type({ size: 22, width: 100, lineHeight: 1.3, italic: true, color: ink.far }),
          { minHeight: 30 },
        ]}
      >
        {status}
        {recording.phase === 'listening' ? <Text style={{ color: ink.faint }}> …</Text> : null}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <SpeakingWaveform meter={recording.phase === 'listening' ? recording.meter : undefined}
          reducedMotion={reducedMotion} />
        <Text style={type({ size: 34, width: 100, tracking: -0.02, color: ink.ink })}>
          {fmtDur(recording.seconds)}
        </Text>
        <Text
          style={[type({ size: 12, width: 90, color: ink.meta }), { marginLeft: 'auto', flexShrink: 1, textAlign: 'right' }]}
        >
          {recording.phase === 'starting'
            ? 'discard if you changed your mind'
            : recording.phase === 'saving'
              ? ''
              : recording.phase === 'discarding'
                ? 'nothing will be kept'
              : micHeld
                ? '↑ slide to lock · release to keep'
                : micLocked
                  ? 'locked · tap the square to keep'
                  : 'tap the square to keep'}
        </Text>
      </View>
    </Animated.View>
  );
}

/**
 * The latest microphone samples move through the trace. Silence leaves a quiet baseline.
 */
function SpeakingWaveform({ meter, reducedMotion }: {
  meter?: RecordingMeter;
  reducedMotion: boolean;
}) {
  const { LIVE } = useRecordTheme();
  const [values] = useState(() => QUIET_WAVEFORM.map(() => new Animated.Value(0)));

  useEffect(() => {
    const draw = (samples: readonly number[]) => {
      values.forEach((value, i) => {
        if (reducedMotion) value.setValue(samples[i]);
        else voiceMotion(value, samples[i], meter ? 85 : 130).start();
      });
    };
    if (!meter) {
      draw(QUIET_WAVEFORM);
      return;
    }
    return meter.subscribe(draw);
  }, [meter, reducedMotion, values]);

  return (
    <View testID="recording-waveform" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 36 }}>
      {values.map((value, i) => {
        const ceiling = [0.38, 0.55, 0.76, 0.91, 1, 0.91, 0.76, 0.55, 0.38][i];
        return (
          <Animated.View
            key={i}
            style={{
              width: 3,
              height: 36,
              borderRadius: 1.5,
              backgroundColor: LIVE,
              transform: [
                {
                  scaleY: value.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.1, ceiling],
                    extrapolate: 'clamp',
                  }),
                },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

function Notice({ notice }: { notice: EdgeNotice }) {
  const { ink, agency } = useRecordTheme();

  const base = type({ size: 13, width: 90, lineHeight: 1.4, color: ink.far });
  switch (notice.kind) {
    case 'mic':
      return (
        <Text style={base}>
          {notice.text}
          {notice.action ? (
            <>
              {' '}
              <Text
                onPress={notice.onAction}
                style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}
              >
                {notice.action}
              </Text>
            </>
          ) : null}
        </Text>
      );
    case 'undo':
      return (
        <Text style={[base, { color: ink.quoted }]}>
          {`removed “${notice.text}” · `}
          <Text onPress={notice.onUndo} style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}>
            bring back
          </Text>
          {` · ${notice.secondsLeft}s`}
        </Text>
      );
    case 'capture':
    case 'reminder':
      return <Text accessibilityRole="alert" style={base}>{notice.text}</Text>;
    case 'held':
      // Nothing to press. The shelf is full and letting something go is the answer, which
      // is done where the held things are, not here.
      return <Text style={[base, { color: ink.far }]}>{notice.text}</Text>;
    case 'sync':
      return (
        <Text
          onPress={notice.onOpen}
          style={[
            base,
            notice.urgent ? { color: agency.ink, fontFamily: face(90, { weight: agency.weight }) } : { color: ink.far },
          ]}
        >
          {notice.text}
        </Text>
      );
    case 'update':
      return (
        <Text style={[base, { color: ink.meta }]}>
          {`chinotto ${notice.version} is in the app store · `}
          <Text onPress={notice.onUpdate} style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}>
            update
          </Text>
          {' · '}
          <Text onPress={notice.onLater}>later</Text>
        </Text>
      );
  }
}

/** Kept local so `Edge` has no dependency beyond React Native itself. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { AccessibilityInfo } = require('react-native') as typeof import('react-native');
    AccessibilityInfo.isReduceMotionEnabled?.().then((v: boolean) => {
      if (alive) setReduced(v);
    });
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}

export { useReducedMotion };
export const EDGE_MOTION = motion;
