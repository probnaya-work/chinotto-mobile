import React, { useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, Share, Text, TextInput, useWindowDimensions, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { aiContext, aiPrompt, webSource, type AiHandoffDraft } from '../aiHandoff';
import type { Material } from '../model/material';
import { useRecordTheme } from './appearance';
import { type } from './type';
import { dismissKeyboard } from './useKeyboardInset';

type Props = {
  thought: Material;
  draft: AiHandoffDraft;
  edit: (changes: Partial<Omit<AiHandoffDraft, 'fragmentId' | 'replyId'>>) => void;
  close: () => void;
  saveReply: (body: string, url: string | null) => Promise<boolean>;
  keyboardInset: Animated.Value;
};

export function AiHandoffSheet({ thought, draft, edit, close, saveReply, keyboardInset }: Props) {
  const { SURFACE, ink, agency, rule, mode } = useRecordTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.3;
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const saved = useRef(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const context = useMemo(() => aiContext(thought, draft.includeSource), [thought, draft.includeSource]);
  const prompt = aiPrompt(draft.question, context);
  const source = thought.url ? webSource(thought.url) : null;

  async function run(task: () => Promise<void>, failure: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice(null);
    try { await task(); }
    catch { setNotice({ text: failure, error: true }); }
    finally { running.current = false; setBusy(false); }
  }

  function share() {
    if (!prompt) return;
    dismissKeyboard();
    void run(async () => { await Share.share({ message: prompt }); },
      'could not open sharing. you can copy the prompt instead.');
  }

  function copy() {
    if (!prompt) return;
    dismissKeyboard();
    void run(async () => {
      if (!await Clipboard.setStringAsync(prompt, { ios: { localOnly: true } })) throw new Error('Clipboard unavailable');
      setNotice({ text: 'prompt copied. paste it into your AI app.' });
    }, 'could not copy the prompt. try again.');
  }

  async function saveText(body: string) {
    const text = body.trim();
    if (!text) {
      setNotice({ text: 'copy the AI reply first, then paste it here.', error: true });
      return;
    }
    if (text === prompt) {
      setNotice({ text: 'that is the prompt. copy the AI reply first.', error: true });
      return;
    }
    // Keep an unsuccessful paste with the same draft ID, including across a Record relock.
    edit({ reply: text });
    if (!await saveReply(text, null)) throw new Error('Continuation unavailable');
    saved.current = true;
    close();
  }

  function pasteReply(text: string) {
    if (saved.current) return;
    dismissKeyboard();
    void run(() => saveText(text), 'could not save the reply. try saving again.');
  }

  function pasteFromClipboard() {
    if (saved.current) return;
    dismissKeyboard();
    void run(async () => {
      let text: string;
      try { text = await Clipboard.getStringAsync(); }
      catch {
        setNotice({ text: 'could not paste. copy the reply and try again.', error: true });
        return;
      }
      await saveText(text);
    }, 'could not save the reply. try saving again.');
  }
  const action = (label: string, press: () => void, disabled = busy, quiet = false) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={press}
      style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}>
      <Text style={type({ size: 14, width: 92, weight: agency.weight, color: quiet ? agency.quiet : agency.ink })}>
        {label}
      </Text>
    </Pressable>
  );
  const fieldStyle = [
    type({ size: 20, width: 100, lineHeight: 1.3, tracking: -0.01, color: ink.ink }),
    { minHeight: 44, paddingVertical: 8, paddingHorizontal: 0 },
  ];

  return (
    <Animated.View accessibilityViewIsModal onAccessibilityEscape={busy ? undefined : close} style={{
      position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 6,
      backgroundColor: SURFACE, paddingTop: 54, paddingHorizontal: 24, paddingBottom: keyboardInset,
    }}>
      <View style={{ flexDirection: stacked ? 'column' : 'row', justifyContent: 'space-between',
        alignItems: stacked ? 'flex-start' : 'center', gap: stacked ? 0 : 12, paddingTop: 12 }}>
        <Text accessibilityRole="header" style={[type({ size: 14, width: 90, color: ink.far }), { flexShrink: 1 }]}>
          ask with AI
        </Text>
        {action('close', close, busy, true)}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 20, paddingBottom: 24, gap: 24 }}>
        <TextInput autoFocus autoCapitalize="none" multiline keyboardAppearance={mode} maxLength={2000}
          accessibilityLabel="question for AI" placeholder="what do you want to ask?" placeholderTextColor={ink.placeholder}
          selectionColor={ink.ink}
          value={draft.question} editable={!busy} onChangeText={(question) => edit({ question })} style={fieldStyle} />
        <View style={{ gap: 12 }}>
          <Text selectable style={[type({ size: 15, width: 100, color: ink.far, lineHeight: 1.4 }), {
            paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: rule.line,
          }]}>
            {context}
          </Text>
          {source ? (
            <Pressable accessibilityRole="checkbox" accessibilityLabel="include source link"
              accessibilityState={{ checked: draft.includeSource }}
              style={{ minHeight: 44, justifyContent: 'center' }}
              disabled={busy} onPress={() => edit({ includeSource: !draft.includeSource })}>
              <Text style={type({ size: 14, width: 92, weight: agency.weight, color: agency.ink })}>
                {draft.includeSource ? '✓ ' : ''}include source link
              </Text>
            </Pressable>
          ) : null}
        </View>
        {draft.reply && !busy ? (
          <View style={{ gap: 8 }}>
            <Text style={type({ size: 12, width: 90, color: ink.meta })}>reply not saved</Text>
            <Text selectable style={type({ size: 15, width: 94, lineHeight: 1.4, color: ink.near })}>{draft.reply}</Text>
            {action('try saving again', () => pasteReply(draft.reply))}
          </View>
        ) : null}
      </ScrollView>
      <View style={{ gap: 12, paddingTop: 8, paddingBottom: 40 }}>
        {notice ? (
          <Text selectable accessibilityRole={notice.error ? 'alert' : undefined} accessibilityLiveRegion="polite"
            style={type({ size: 13, width: 92, lineHeight: 1.4, color: ink.far })}>
            {notice.text}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 28 }}>
          {action('share prompt', share, busy || !prompt)}
          {action('copy prompt', copy, busy || !prompt)}
        </View>
        <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center',
          justifyContent: 'space-between', gap: 12, paddingTop: 16, borderTopWidth: 1, borderTopColor: rule.hair }}>
          <Text style={[type({ size: 12, width: 90, color: ink.meta }), { flexShrink: 1 }]}>save AI reply</Text>
          {Clipboard.isPasteButtonAvailable ? (
            <Clipboard.ClipboardPasteButton
              testID="paste-ai-reply"
              acceptedContentTypes={['plain-text']}
              onPress={(data) => { if (data.type === 'text') pasteReply(data.text); }}
              pointerEvents={busy ? 'none' : 'auto'}
              accessibilityState={{ disabled: busy }}
              accessibilityHint="Save the pasted text as an AI reply to this thought"
              backgroundColor={agency.ink}
              foregroundColor={agency.ground}
              cornerStyle="small"
              displayMode="labelOnly"
              style={{ width: Math.min(width - 48, 96 * fontScale), height: Math.max(44, 44 * fontScale), opacity: busy ? 0.45 : 1 }}
            />
          ) : action('paste reply', pasteFromClipboard)}
        </View>
      </View>
    </Animated.View>
  );
}
