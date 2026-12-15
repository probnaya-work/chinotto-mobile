import React, { useEffect } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, Text, TextInput } from 'react-native';
import { SafeAreaProvider, SafeAreaView, initialWindowMetrics } from 'react-native-safe-area-context';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { onAuthStateChanged } from 'firebase/auth';
import { getOrInitAuth } from '../../sync/firebaseAuth';
import { getOrInitFirestore } from '../../sync/firebaseSync';
import type { SharedEntry } from '../../sync/contactSharing';
import { useContactPicker } from '../../sync/useContactPicker';
import { useRecordTheme } from './appearance';
import { type } from './type';

export function Contacts(props: { uid: string; name: string; entry?: SharedEntry; invitation?: string; onClose: () => void }) {
  const { ink, agency, SURFACE } = useRecordTheme();
  const picker = useContactPicker(getOrInitFirestore(), props.uid, props.name, props.entry, randomUUID,
    text => digestStringAsync(CryptoDigestAlgorithm.SHA256, text),
    async url => { await Share.share(Platform.OS === 'ios' ? { url } : { message: url }); }, props.invitation);
  useEffect(() => onAuthStateChanged(getOrInitAuth(), user => {
    if (user?.uid !== props.uid) props.onClose();
  }), [props.uid, props.onClose]);
  const actionText = type({ size: 16, width: 94, color: agency.ink });
  return <Modal visible animationType="slide" onRequestClose={props.onClose}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}><SafeAreaView style={{ flex: 1, backgroundColor: SURFACE }}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: SURFACE }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 12 }}>
        <Pressable accessibilityRole="button" onPress={props.onClose} style={{ minHeight: 44 }}>
          <Text style={actionText}>‹ back</Text>
        </Pressable>
        <Text accessibilityRole="header" style={type({ size: 24, width: 94, color: ink.near })}>{picker.title}</Text>
        {picker.entryPreview ? <Text numberOfLines={3} style={{ ...type({ size: 16, width: 94, color: ink.near }),
          paddingLeft: 12, borderLeftWidth: 2, borderColor: ink.far }}>{picker.entryPreview}</Text> : null}
        {picker.hint ? <Text style={type({ size: 16, width: 94, color: ink.far })}>{picker.hint}</Text> : null}
        {picker.fields.map(field => <TextInput key={field.label} accessibilityLabel={field.label}
          placeholder={field.label} placeholderTextColor={ink.far} autoCapitalize="none" autoCorrect={false}
          editable={!picker.busy} maxLength={field.maxLength} value={field.value} onChangeText={field.change}
          style={{ ...type({ size: 18, width: 94, color: ink.near }), minHeight: 48, borderBottomWidth: 1, borderColor: ink.far }} />)}
        {picker.actions.map((action, i) => <Pressable key={i} accessibilityRole="button" disabled={picker.busy}
          onPress={action.run} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={actionText}>{action.label}</Text>
        </Pressable>)}
        <Text accessibilityLiveRegion="polite" style={actionText}>{picker.busy ? 'Working…' : picker.message}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView></SafeAreaProvider>
  </Modal>;
}


export function ContactInvitationGate(props: {
  state: string; configured: boolean; onSignIn: () => void; onClose: () => void;
}) {
  const { ink, agency, SURFACE } = useRecordTheme();
  const checking = props.state === 'checking';
  const actionText = type({ size: 16, width: 94, color: agency.ink });
  return <Modal visible animationType="slide" onRequestClose={props.onClose}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <SafeAreaView style={{ flex: 1, backgroundColor: SURFACE }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
          <Text accessibilityRole="header" style={type({ size: 24, width: 94, color: ink.near })}>contact invitation</Text>
          <Text style={type({ size: 16, width: 94, color: ink.far })}>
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
