import { useRecordTheme } from './appearance';
import React, { useRef, useState } from 'react';
import { Animated, Pressable, Text, View, type TextInputInstance } from 'react-native';
import { Edge, useReducedMotion, type EdgeProps } from './Edge';
import { RecordOpening } from './record-opening';
import { useKeyboardInset } from './useKeyboardInset';

import { type } from './type';

export function LockedCapture({ inputRef, capture, words, change, onInputActivity, onUnlock, busy, error, onSettings, voice }: {
  inputRef: React.RefObject<TextInputInstance | null>;
  capture: (body: string) => Promise<unknown>;
  words: string;
  change: (text: string) => void;
  onInputActivity?: () => void;
  onUnlock: () => void;
  busy: boolean;
  error: string | null;
  onSettings: () => void;
  voice: Pick<EdgeProps, 'recording' | 'voice' | 'onStartRecording' | 'onStopRecording' | 'onCancelRecording'>;
}) {
  const { ink, SURFACE } = useRecordTheme();

  const wordsNow = useRef(words);
  wordsNow.current = words;
  const [message, setMessage] = useState('the record is locked. a new thought can still land.');
  const [focused, setFocused] = useState(false);
  const keyboardInset = useKeyboardInset();
  const reducedMotion = useReducedMotion();
  const save = async () => {
    const text = wordsNow.current;
    if (!text.trim()) return;
    change('');
    try { await capture(text); setMessage('saved on this phone.'); }
    catch { change(text); setMessage('could not save. your words are still here.'); }
  };
  return <View style={{ flex: 1, backgroundColor: SURFACE, paddingTop: 90 }}>
    <View style={{ paddingHorizontal: 24, gap: 18 }}>
      <Text style={type({ size: 15, width: 90, color: ink.meta })}>{error ?? message}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="open the record" disabled={busy} onPress={onUnlock}>
        <Text style={type({ size: 17, width: 90, color: ink.near })}>{busy ? 'authenticating…' : 'open the record ›'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onSettings}>
        <Text style={type({ size: 13, width: 90, color: ink.meta })}>settings</Text>
      </Pressable>
    </View>
    {busy ? <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0,
      bottom: keyboardInset, justifyContent: 'center' }}>
      <RecordOpening reducedMotion={reducedMotion} />
    </Animated.View> : null}
    <Edge captureOnly input={words} onChangeInput={(text) => { onInputActivity?.(); wordsNow.current = text; change(text); }} onSubmit={() => void save()} inputRef={inputRef}
      focused={focused} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPressCaret={() => inputRef.current?.focus()}
      anchored={false} onClearAnchor={() => {}} findSummary={null} notices={[]}
      keyboardInset={keyboardInset} {...voice} />
  </View>;
}
