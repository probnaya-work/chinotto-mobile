import React, { useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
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
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const saved = useRef(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const context = useMemo(() => aiContext(thought, draft.includeSource), [thought, draft.includeSource]);
  const prompt = aiPrompt(draft.question, context);
  const replying = draft.mode === 'reply';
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
    void run(async () => {
      const Clipboard: typeof import('expo-clipboard') = require('expo-clipboard');
      if (!await Clipboard.setStringAsync(prompt, { ios: { localOnly: true } })) throw new Error('Clipboard unavailable');
      setNotice({ text: 'prompt copied. paste it into your AI app.' });
    }, 'could not copy the prompt. try again.');
  }

  function save() {
    if (saved.current || !draft.reply.trim()) return;
    const url = webSource(draft.replySource);
    if (draft.replySource.trim() && !url) {
      setNotice({ text: 'enter a full http or https source link.', error: true });
      return;
    }
    void run(async () => {
      if (!await saveReply(draft.reply, url)) throw new Error('Continuation unavailable');
      saved.current = true;
      close();
    }, 'could not save the reply. your words are still here.');
  }

  const switchMode = () => {
    setNotice(null);
    edit({ mode: replying ? 'question' : 'reply' });
  };
  const action = (label: string, press: () => void, filled = false, disabled = busy) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={press}
      style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: filled ? 14 : 4,
        backgroundColor: filled ? agency.ink : undefined, opacity: disabled ? 0.45 : 1 }}>
      <Text style={type({ size: 15, width: 94, weight: agency.weight, color: filled ? agency.ground : agency.ink })}>
        {label}
      </Text>
    </Pressable>
  );
  const fieldStyle = [
    type({ size: 18, width: 100, lineHeight: 1.4, color: ink.ink }),
    { minHeight: 44, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: rule.line },
  ];

  return (
    <Animated.View accessibilityViewIsModal style={{
      position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 6,
      backgroundColor: SURFACE, paddingTop: 54, paddingHorizontal: 24, paddingBottom: keyboardInset,
    }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text accessibilityRole="header" style={[type({ size: 23, width: 100, color: ink.ink }), { flexShrink: 1 }]}>
          {replying ? 'save AI reply' : 'ask with AI'}
        </Text>
        {action('close', close)}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingTop: 12, paddingBottom: 16, gap: 14 }}>
        {replying ? <>
          <TextInput autoFocus autoCapitalize="none" multiline keyboardAppearance={mode}
            accessibilityLabel="AI reply" placeholder="paste the AI reply" placeholderTextColor={ink.placeholder}
            value={draft.reply} editable={!busy} onChangeText={(reply) => edit({ reply })} style={fieldStyle} />
          <TextInput autoCapitalize="none" autoCorrect={false} keyboardType="url" keyboardAppearance={mode}
            accessibilityLabel="reply source link" placeholder="reply source link (optional)" placeholderTextColor={ink.placeholder}
            value={draft.replySource} editable={!busy} onChangeText={(replySource) => edit({ replySource })} style={fieldStyle} />
        </> : <>
          <TextInput autoFocus autoCapitalize="none" multiline keyboardAppearance={mode} maxLength={2000}
            accessibilityLabel="question for AI" placeholder="what do you want to ask?" placeholderTextColor={ink.placeholder}
            value={draft.question} editable={!busy} onChangeText={(question) => edit({ question })} style={fieldStyle} />
          {source ? (
            <Pressable accessibilityRole="checkbox" accessibilityLabel="include source link"
              accessibilityState={{ checked: draft.includeSource }}
              style={{ minHeight: 44, justifyContent: 'center' }}
              disabled={busy} onPress={() => edit({ includeSource: !draft.includeSource })}>
              <Text style={type({ size: 14, width: 94, color: agency.ink })}>
                {draft.includeSource ? '✓ ' : ''}include source link
              </Text>
            </Pressable>
          ) : null}
          <Text selectable style={type({ size: 15, width: 94, color: ink.near, lineHeight: 1.4 })}>
            {context}
          </Text>
        </>}
      </ScrollView>
      {notice ? (
        <Text accessibilityRole={notice.error ? 'alert' : undefined} accessibilityLiveRegion="polite"
          style={type({ size: 14, width: 94, color: ink.far })}>
          {notice.text}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 8, paddingBottom: 24 }}>
        {replying ? action('save as continuation', save, true, busy || !draft.reply.trim()) : <>
          {action('share prompt', share, true, busy || !prompt)}
          {action('copy prompt', copy, false, busy || !prompt)}
        </>}
        {action(replying ? 'back to question' : 'save a reply', switchMode)}
      </View>
    </Animated.View>
  );
}
