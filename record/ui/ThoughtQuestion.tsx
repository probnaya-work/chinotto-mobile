import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { askThought, reportReply, watchQuestionAccount, questionAllowance, QuestionLimit, type Allowance } from '../askThought';
import { billingTestLabel, QuestionPlans, resetDate } from './QuestionPlans';
import { prepareAiContext, sourceForAi, withoutInvitations, type AiHandoffDraft } from '../aiHandoff';
import type { Material } from '../model/material';
import { useRecordTheme } from './appearance';
import { type } from './type';
import { dismissKeyboard } from './useKeyboardInset';

type Props = {
  thought: Material;
  draft: AiHandoffDraft;
  edit: (changes: Partial<AiHandoffDraft>) => void;
  close: () => void;
  saveReply: (body: string, url: null) => Promise<boolean>;
};

export function ThoughtQuestion({ thought, draft, edit, close, saveReply }: Props) {
  const { ink, rule, LIVE } = useRecordTheme();
  const [busy, setBusy] = useState(false);
  const [checkingPlan, setCheckingPlan] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [report, setReport] = useState<'idle' | 'confirm' | 'sent'>('idle');
  const onAccountChange = useRef(close);
  onAccountChange.current = close;
  useEffect(() => watchQuestionAccount(() => onAccountChange.current()), []);
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState<Allowance | null>(null);
  const [checking, setChecking] = useState(true);
  const [revision, retry] = React.useReducer(n => n + 1, 0);
  const testLabel = billingTestLabel(status);
  const answered = !!draft.reply;
  useEffect(() => {
    if (answered) return;
    let active = true;
    setChecking(true);
    setNotice('');
    void questionAllowance().then(value => {
      if (active) setStatus(value);
    }).catch(error => {
      if (active) setNotice(error instanceof Error ? error.message : 'Could not check your questions.');
    }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [answered, revision]);
  useEffect(() => {
    if (!status || answered) return;
    const remaining = Date.parse(status.resetsAt) - Date.now();
    if (remaining <= 0 || remaining > 2147483000) return;
    const timer = setTimeout(retry, remaining + 100);
    return () => clearTimeout(timer);
  }, [status, answered]);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const { context, shortened, linksChanged } = prepareAiContext(thought, draft.includeSource);
  const showPreview = !!context && (shortened || linksChanged);
  const source = sourceForAi(thought);
  const included = [thought.selectedText?.trim() && 'saved quote', source && draft.includeSource && 'source link']
    .filter(Boolean).join(' and ');
  const disclosure = included
    ? `Google Gemini receives this thought (including the ${included}) and your question.`
    : 'Only this thought and your question go to Google Gemini.';
  const privateLink = withoutInvitations(draft.question) !== draft.question ||
    /https?:\/\/\S*[?#@]/i.test(draft.question);
  const disabled = privateLink || checkingPlan || checking || !status?.remaining || busy || !draft.question.trim() || !context;
  async function submit() {
    if (disabled || running.current) return;
    running.current = true;
    setBusy(true); setNotice(''); dismissKeyboard();
    try {
      const result = await askThought(draft.question.trim(), context);
      if (!mounted.current) return;
      if (result.allowance) setStatus(result.allowance);
      edit({ reply: result.answer, truncated: result.truncated });
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof QuestionLimit) setStatus(error.allowance);
      else setNotice(error instanceof Error ? error.message : 'Could not get an answer.');
    } finally { running.current = false; if (mounted.current) setBusy(false); }
  }
  async function flag() {
    if (busy || running.current || !draft.reply) return;
    running.current = true;
    setBusy(true);
    setNotice('');
    try {
      await reportReply(draft.reply);
      if (mounted.current) setReport('sent');
    } catch {
      if (mounted.current) setNotice('Could not send this report. Please try again.');
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function save() {
    if (running.current || !draft.reply) return;
    running.current = true; setBusy(true); setNotice('');
    try {
      if (!await saveReply(draft.reply, null)) throw new Error();
      if (mounted.current) close();
    } catch {
      if (mounted.current) setNotice('Could not save this reply. Tap Save with this thought to retry.');
    } finally { running.current = false; if (mounted.current) setBusy(false); }
  }
  const meta = type({ size: 12, width: 94, italic: true, color: ink.far });
  return <View style={{ marginTop: 22, borderTopWidth: .7, borderColor: rule.line }}>
    <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
      <Text style={meta}>{draft.reply ? 'Your question' : 'Ask with AI'}</Text>
      <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close question"
        style={{ minHeight:44, minWidth:44, justifyContent:'center', alignItems:'flex-end' }}><Text style={meta}>close</Text></Pressable>
    </View>
    {draft.reply ? <Text style={type({size:16,width:96,color:ink.near,lineHeight:1.35})}>{draft.question}</Text> :
      status?.remaining === 0 ? <QuestionPlans status={status} refresh={setStatus} /> :
      !status ? (checking ? <Text style={meta}>Checking your questions…</Text> :
        <Pressable accessibilityRole="button" onPress={retry} style={{minHeight:46,justifyContent:'center'}}>
          <Text style={type({size:14,width:94,color:LIVE})}>Try again</Text>
        </Pressable>) : <>
      <View style={{ flexDirection:'row', alignItems:'center', gap:8 }}>
        <TextInput autoFocus multiline accessibilityLabel="question for AI" placeholder="Ask about this thought…"
          placeholderTextColor={ink.meta} editable={!busy} maxLength={2000} value={draft.question} onChangeText={question=>edit({question})}
          style={[type({size:17,width:96,color:ink.near,lineHeight:1.35}),{flex:1,minHeight:48,paddingHorizontal:0}]} />
      </View>
      {source ? <Pressable accessibilityRole="checkbox" accessibilityLabel="include source link"
        accessibilityState={{checked:draft.includeSource}} disabled={busy} onPress={()=>edit({includeSource:!draft.includeSource})}
        style={{minHeight:44,justifyContent:'center'}}>
        <Text style={meta}>{draft.includeSource?'✓ ':''}include source link · {source}</Text>
      </Pressable> : null}
      <Text style={[meta, { marginBottom: showPreview ? 0 : 14 }]}>{privateLink
        ? 'Remove invitation codes or private link details from the question first.'
        : !context ? 'Include the link above to ask about it. Check the address for private details.'
        : disclosure}</Text>
      {showPreview && <>
        <Text style={[meta, { marginTop: 6 }]}>
          {[shortened && 'Text shortened.', linksChanged && 'Private link details removed.'].filter(Boolean).join(' ')}
        </Text>
        <Pressable onPress={() => setExpanded(!expanded)} accessibilityRole="button"
          accessibilityState={{expanded}} style={{minHeight:44,justifyContent:'center'}}>
          <Text style={meta}>{expanded ? 'Close preview ↑' : 'Preview text ↓'}</Text>
        </Pressable>
        {expanded && <Text selectable style={[type({size:14,width:94,color:ink.near,lineHeight:1.4}),
          { marginBottom: 14 }]}>{context}</Text>}
      </>}
      <Pressable accessibilityRole="button" accessibilityLabel="Send to Google Gemini" disabled={disabled}
        accessibilityState={{disabled}} onPress={submit}
        style={{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderTopWidth:.7,borderColor:rule.line}}>
        <Text style={type({size:15,width:94,color:disabled ? ink.far : LIVE})}>{busy ? 'Waiting for Gemini…' : 'Send to Google Gemini'}</Text>
        <Svg width={16} height={16} viewBox="0 0 16 16"><Path d="M2 8h12m-5-5 5 5-5 5" stroke={disabled ? ink.far : LIVE} strokeWidth={1.2} fill="none"/></Svg>
      </Pressable>
      <View style={{marginTop:8, gap:6}}>
        <Text accessibilityLiveRegion="polite" style={type({size:13,width:94,color:LIVE})}>
          {testLabel && testLabel + ' · '}{status.pro ? 'Pro · ' : ''}{status.remaining}{status.pro ? '' : ' free'} {status.remaining === 1 ? 'question' : 'questions'} left this month
        </Text>
        {!busy && !checking && !status.pro &&
          <QuestionPlans status={status} refresh={setStatus} onBusyChange={setCheckingPlan} />}
      </View>
    </>}
    {draft.reply ? <View style={{marginTop:22,borderLeftWidth:1.5,borderColor:LIVE,paddingLeft:14}}>
      <Text style={type({size:12,width:94,italic:true,color:LIVE})}>AI reply</Text>
      <Text selectable accessibilityLiveRegion="polite" style={[type({size:16,width:96,color:ink.near,lineHeight:1.42}),{marginTop:7}]}>{draft.reply}</Text>
      {draft.truncated && <Text style={meta}>Answer length limit reached.</Text>}
      <Pressable disabled={busy} accessibilityRole="button" onPress={save} style={{minHeight:48,justifyContent:'center'}}>
        <Text style={type({size:14,width:94,color:LIVE})}>Save with this thought</Text>
      </Pressable>
      <Text style={meta}>Saved replies join your Record and sync when sync is on.</Text>
      {report === 'sent' ? <Text style={meta} accessibilityLiveRegion="polite">Reply reported.</Text> :
        report === 'confirm' ? <>
          <Text style={meta}>Send the reply above to Chinotto for review under your account? Your question and thought won’t be attached. Check the reply for private details.</Text>
          <View style={{flexDirection:'row', gap:24}}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={flag} style={{minHeight:44,justifyContent:'center'}}><Text style={meta}>Send report</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => setReport('idle')} style={{minHeight:44,justifyContent:'center'}}><Text style={meta}>Cancel</Text></Pressable>
          </View>
        </> : <Pressable accessibilityRole="button" disabled={busy} onPress={() => setReport('confirm')} style={{minHeight:44,justifyContent:'center'}}>
          <Text style={meta}>Report reply</Text>
        </Pressable>}
      {status?.remaining === 0 && !status.inFlight &&
        <Text style={meta}>{status.limit} more questions on {resetDate(status)}.</Text>}
    </View> : null}
    {!!notice && <Text accessibilityRole="alert" style={meta}>{notice}</Text>}
  </View>;
}
