import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, initialWindowMetrics } from 'react-native-safe-area-context';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { onAuthStateChanged } from 'firebase/auth';
import { getOrInitAuth } from '../../sync/firebaseAuth';
import { getOrInitFirestore } from '../../sync/firebaseSync';
import type { SharedEntry } from '../../sync/contactSharing';
import { useContactPicker } from '../../sync/useContactPicker';
import { useRecordTheme } from './appearance';
import { type } from './type';
import { Mark } from './Mark';
import { ThoughtEcho } from './ThoughtEcho';
import Svg, { Path } from 'react-native-svg';

export function Contacts(props: { uid: string; name: string; entry?: SharedEntry; invitation?: string; onClose: () => void }) {
  const { ink, agency, rule, LIVE, SURFACE } = useRecordTheme();
  const picker = useContactPicker(getOrInitFirestore(), props.uid, props.name, props.entry, randomUUID,
    text => digestStringAsync(CryptoDigestAlgorithm.SHA256, text),
    async url => { await Share.share(Platform.OS === 'ios' ? { url } : { message: url }); }, props.invitation);
  useEffect(() => onAuthStateChanged(getOrInitAuth(), user => {
    if (user?.uid !== props.uid) props.onClose();
  }), [props.uid, props.onClose]);

  const actionText = type({ size: 15, width: 94, color: agency.ink });
  const small = type({ size: 13, width: 94, lineHeight: 1.28, color: ink.far });
  const isInvitation = ['opening', 'preview', 'invite', 'created', 'join', 'unavailable'].includes(picker.stage);
  return <Modal visible animationType="slide" onRequestClose={props.onClose}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}><SafeAreaView style={{ flex: 1, backgroundColor: SURFACE }}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: SURFACE }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}>
        <Pressable accessibilityRole="button" onPress={props.onClose} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={small}>‹ back</Text>
        </Pressable>
        {isInvitation && <View style={{ marginTop: 16, marginBottom: 8 }}><Mark size={30} color={LIVE} /></View>}
        <Text accessibilityRole="header" style={[type({ size: 16, width: 94, color: ink.near }), { marginVertical: 8 }]}>{picker.title}</Text>
        {picker.entryPreview ? <>
          <SharedThoughtText key={picker.entryPreview} text={picker.entryPreview} />
          <ThoughtEcho text={picker.entryPreview} recipient={picker.recipient} sent={picker.stage === 'sent'} />
        </> : null}
        {picker.hint ? <Text style={[small, { marginTop: 12, marginBottom: 4 }]}>{picker.hint}</Text> : null}
        {picker.fields.map(field => <View key={field.label} style={{ marginTop: 12 }}>
          <Text style={small}>{field.label}</Text>
          <TextInput accessibilityLabel={field.label} placeholder={field.label} placeholderTextColor={ink.far}
            autoCapitalize={field.label === 'Your name' ? 'words' : 'none'} autoCorrect={false}
            editable={!picker.busy} maxLength={field.maxLength} value={field.value} onChangeText={field.change}
            style={{ ...type({ size: 16, width: 94, color: ink.near }), minHeight: 48, borderBottomWidth: 1, borderColor: rule.line }} />
        </View>)}
        {picker.actions.map(action => <Pressable key={action.contactUid ?? 'action:' + action.label} accessibilityRole="button"
          accessibilityState={{ disabled: picker.busy }} disabled={picker.busy} onPress={action.run}
          style={({ pressed }) => ({ minHeight: action.contactUid ? 48 : 44, flexDirection: 'row', alignItems: 'center', gap: 12,
            borderBottomWidth: action.contactUid ? 0.5 : 0, borderColor: rule.line, opacity: pressed || picker.busy ? .65 : 1 })}>
          <Text style={[actionText, { flex: 1 }]}>{action.label}</Text>
          {action.contactUid && <Svg accessible={false} width={16} height={16} viewBox="0 0 24 24">
            <Path d="M3 12h16m-6-6 6 6-6 6" fill="none" stroke={ink.far} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>}
        </Pressable>)}
        {picker.stage === 'sent' && <Pressable accessibilityRole="button" onPress={props.onClose} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={actionText}>done</Text>
        </Pressable>}
        {(picker.busy || (picker.message && (picker.stage !== 'sent' || picker.message.startsWith('Already sent')))) ? <Text accessibilityLiveRegion="polite" style={[small, { marginTop: 8 }]}>{picker.busy ? 'Working…' : picker.message}</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}


function SharedThoughtText({ text }: { text: string }) {
  const { ink, agency } = useRecordTheme();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const textStyle = type({ size: 19, width: 96, lineHeight: 1.2, color: ink.ink });
  return <View>
    <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      pointerEvents="none" style={[textStyle, { position: 'absolute', left: 0, right: 0, opacity: 0 }]}
      onTextLayout={event => setOverflows(event.nativeEvent.lines.length > 3)}>{text}</Text>
    <Text numberOfLines={expanded ? undefined : 3} style={textStyle}>{text}</Text>
    {overflows && <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
      style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => setExpanded(!expanded)}>
      <Text style={type({ size: 13, width: 94, color: agency.ink })}>{expanded ? 'show less' : 'read full thought'}</Text>
    </Pressable>}
  </View>;
}

export function ContactInvitationGate(props: {
  state: string; configured: boolean; onSignIn: () => void; onClose: () => void;
}) {
  const { ink, agency, SURFACE } = useRecordTheme();
  const checking = props.state === 'checking';
  const actionText = type({ size: 15, width: 94, color: agency.ink });
  return <Modal visible animationType="slide" onRequestClose={props.onClose}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <SafeAreaView style={{ flex: 1, backgroundColor: SURFACE }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16, gap: 8 }}>
          <Mark size={30} />
          <Text accessibilityRole="header" style={type({ size: 17, width: 94, color: ink.near })}>contact invitation</Text>
          <Text style={type({ size: 15, width: 94, color: ink.far })}>
            {!props.configured ? 'Contact sharing is unavailable in this build.'
              : checking ? 'Checking your account…' : 'Connect your Chinotto account to see who invited you.'}
          </Text>
          {props.configured && !checking && <Pressable accessibilityRole="button" onPress={props.onSignIn}
            style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={actionText}>continue to sync</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" onPress={props.onClose} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={actionText}>not now</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}
