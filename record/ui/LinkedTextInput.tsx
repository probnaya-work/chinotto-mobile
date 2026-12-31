import React, { useImperativeHandle, useRef, useState } from 'react';
import {
  findNodeHandle, Platform, requireNativeComponent, StyleSheet, TextInput, UIManager,
  useWindowDimensions, type NativeSyntheticEvent, type TextInputInstance, type TextInputProps, type ViewProps,
} from 'react-native';
import { useRecordTheme } from './appearance';

type Change = NativeSyntheticEvent<{ text: string; eventCount: number }>;
type NativeProps = ViewProps & {
  value: string; mostRecentEventCount: number; onLinkedChange: (event: Change) => void;
  onLinkedContentSizeChange: (event: NativeSyntheticEvent<{ height: number }>) => void;
  onLinkedSubmitEditing: (event: NativeSyntheticEvent<{ text: string }>) => void;
  onLinkedFocus: () => void; onLinkedBlur: () => void;
  textFontFamily?: string; textFontSize: number; textLineHeight: number; verticalPadding: number;
  foregroundColor: string; linkColor: string; placeholder?: string; placeholderColor?: string;
  autoFocus: boolean; submitOnReturn: boolean; darkKeyboard: boolean; canEdit: boolean;
  focusRequest: number; blurRequest: number;
};
const available = Platform.OS === 'ios' && Boolean(UIManager.getViewManagerConfig('ChinottoLinkedTextInput'));
const NativeInput = available ? requireNativeComponent<NativeProps>('ChinottoLinkedTextInput') : null;

/** UITextView owns attributed selection/paste; the existing body string owns persistence. */
export const LinkedTextInput = React.forwardRef<TextInputInstance, TextInputProps>(function LinkedTextInput(props, forwarded) {
  const { ink, agency, mode } = useRecordTheme();
  const { fontScale } = useWindowDimensions();
  const nativeRef = useRef<React.ComponentRef<NonNullable<typeof NativeInput>>>(null);
  const fallbackRef = useRef<TextInputInstance>(null);
  const focused = useRef(false);
  const [eventCount, setEventCount] = useState(0);
  const [height, setHeight] = useState(0);
  const [focusRequest, requestFocus] = useState(0);
  const [blurRequest, requestBlur] = useState(0);
  const flat = StyleSheet.flatten(props.style) ?? {};
  const size = Number(flat.fontSize ?? 20) * (props.allowFontScaling === false ? 1 : fontScale);
  const padding = Number(flat.paddingVertical ?? 0);
  useImperativeHandle(forwarded, () => NativeInput ? ({
    focus: () => requestFocus(value => value + 1),
    blur: () => requestBlur(value => value + 1),
    isFocused: () => focused.current,
    clear: () => props.onChangeText?.(''),
  } as TextInputInstance) : fallbackRef.current!, [props.onChangeText]);

  if (!NativeInput) return <TextInput {...props} ref={fallbackRef} />;
  const event = (text: string) => ({ nativeEvent: { text, eventCount, target: findNodeHandle(nativeRef.current) ?? 0 } });
  return <NativeInput ref={nativeRef} testID={props.testID} accessibilityLabel={props.accessibilityLabel}
    value={props.value ?? ''} mostRecentEventCount={eventCount}
    onLinkedChange={change => {
      setEventCount(change.nativeEvent.eventCount);
      props.onChangeText?.(change.nativeEvent.text);
    }}
    onLinkedContentSizeChange={change => setHeight(change.nativeEvent.height)}
    onLinkedSubmitEditing={change => props.onSubmitEditing?.(event(change.nativeEvent.text) as Parameters<NonNullable<TextInputProps['onSubmitEditing']>>[0])}
    onLinkedFocus={() => { focused.current = true; props.onFocus?.(event(props.value ?? '') as never); }}
    onLinkedBlur={() => { focused.current = false; props.onBlur?.(event(props.value ?? '') as never); }}
    autoFocus={Boolean(props.autoFocus)} submitOnReturn={props.submitBehavior === 'submit'}
    focusRequest={focusRequest} blurRequest={blurRequest}
    darkKeyboard={(props.keyboardAppearance ?? mode) === 'dark'} canEdit={props.editable !== false}
    placeholder={props.placeholder} placeholderColor={String(props.placeholderTextColor ?? ink.placeholder)}
    textFontFamily={flat.fontFamily} textFontSize={size}
    textLineHeight={Number(flat.lineHeight ?? Number(flat.fontSize ?? 20) * 1.3) * fontScale}
    verticalPadding={padding} foregroundColor={String(flat.color ?? ink.ink)} linkColor={agency.ink}
    style={[props.style, { height: Math.max(size * 1.3 + padding * 2, height), paddingVertical: 0 }]} />;
});
