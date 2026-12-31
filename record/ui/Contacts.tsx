import { SwipeBack } from './Swipe';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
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
import { InvitationReady } from './InvitationReady';
import { ThoughtEcho } from './ThoughtEcho';
import { ContactsEcho } from './contacts-echo';
import { DeliveryMark, deliveryStatusLabel } from './delivery-mark';
import { Marked } from './Marked';
import { parts } from '../model/words';
import { readableLinkedText } from '../model/inlineLinks';
import Svg, { Path } from 'react-native-svg';

const hashSharedText = (text: string) => digestStringAsync(CryptoDigestAlgorithm.SHA256, text);

export function Contacts(props: { uid: string; name: string; entry?: SharedEntry; invitation?: string; onClose: () => void }) {
  const { ink, agency, rule, LIVE, SURFACE } = useRecordTheme();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const picker = useContactPicker(getOrInitFirestore(), props.uid, props.name, props.entry, randomUUID,
    hashSharedText,
    async url => { await Share.share(Platform.OS === 'ios' ? { url } : { message: url }); }, props.invitation);
  useEffect(() => onAuthStateChanged(getOrInitAuth(), user => {
    if (user?.uid !== props.uid) props.onClose();
  }), [props.uid, props.onClose]);

  const actionText = type({ size: 15, width: 94, color: agency.ink });
  const small = type({ size: 13, width: 94, lineHeight: 1.28, color: ink.far });
  const isInvitation = ['opening', 'preview', 'invite', 'created', 'join', 'unavailable'].includes(picker.stage);
  const choosing = picker.stage === 'contacts';
  useEffect(() => { if (!choosing) setSearchFocused(false); }, [choosing]);
  const choosingRecipient = choosing && Boolean(props.entry);
  const contacts = picker.actions.filter(action => action.contactUid);
  const needle = query.trim().toLocaleLowerCase();
  const searching = searchFocused || Boolean(needle);
  const list = useRef<FlatList<(typeof contacts)[number]>>(null);
  const matches = needle ? contacts.filter(action => action.label.toLocaleLowerCase().includes(needle)) : contacts;
  // watchContacts supplies alphabetical order within each group.
  const rows = choosingRecipient
    ? [...matches.filter(action => action.deliveryStatus), ...matches.filter(action => !action.deliveryStatus)]
    : matches;
  const invite = picker.actions.find(action => action.placement === 'invite');
  const back = picker.actions.find(action => action.placement === 'back');
  const otherActions = picker.actions.filter(action => !action.placement && !action.contactUid);
  const secondary = picker.actions.filter(action => action.placement === 'secondary');
  const fromLink = props.invitation && ['preview', 'unavailable', 'opening'].includes(picker.stage);
  const leave = fromLink ? props.onClose : back?.run ?? props.onClose;
  const backLabel = back && props.entry ? '‹ recipients' : choosingRecipient ? '‹ thought' : '‹ back';
  const status = picker.busy ? 'Working…' : picker.message;
  const renderAction = (action: (typeof picker.actions)[number], kind: 'contact' | 'invite' | 'primary' | 'secondary', index = 0) => {
    const featured = kind === 'primary';
    const inline = kind === 'invite';
    const submitsField = featured && picker.fields.length > 0;
    return <Pressable key={action.contactUid ?? 'action:' + action.label + index} accessibilityRole="button"
      accessibilityLabel={action.deliveryStatus ? action.label + ', ' + deliveryStatusLabel[action.deliveryStatus] : action.label}
      accessibilityHint={action.deliveryStatus ? 'Long press for delivery status' : undefined}
      onLongPress={action.deliveryStatus ? () => Alert.alert(action.label, deliveryStatusLabel[action.deliveryStatus!]) : undefined}
      accessibilityState={{ disabled: picker.busy }} disabled={picker.busy} onPress={action.run}
      style={({ pressed }) => ({
        minHeight: featured || kind === 'contact' ? 48 : 44, minWidth: 44,
        flexDirection: 'row', alignItems: 'center', justifyContent: submitsField ? 'flex-end' : 'flex-start', gap: 8,
        alignSelf: inline || kind === 'secondary' ? 'flex-start' : 'stretch',
        borderTopWidth: featured && !submitsField ? 1 : 0, borderBottomWidth: kind === 'contact' ? 0.5 : 0,
        borderColor: rule.line, opacity: pressed || picker.busy ? .6 : 1,
      })}>
      {inline && <Svg accessible={false} width={12} height={12} viewBox="0 0 12 12">
        <Path d="M1 6h10M6 1v10" stroke={agency.quiet} strokeWidth={1} />
      </Svg>}
      <View style={{ flexShrink: 1, flexGrow: (featured && !submitsField) || (kind === 'contact' && !action.deliveryStatus) ? 1 : 0 }}>
        <Text style={inline || kind === 'secondary' ? small : actionText}>{inline ? 'Invite' : featured && action.placement === 'invite' ? 'Invite a contact' : action.label}</Text>
      </View>
      {action.deliveryStatus ? <DeliveryMark status={action.deliveryStatus} /> : (featured || kind === 'contact') && <Svg accessible={false} width={16} height={16} viewBox="0 0 24 24">
        <Path d="M3 12h16m-6-6 6 6-6 6" fill="none" stroke={submitsField ? LIVE : ink.far} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>}
    </Pressable>;
  };
  const footer = <>
    {props.entry && picker.deliveries.length > 0 && <View style={{ marginTop: 8 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Sharing history" accessibilityState={{ expanded: historyOpen }}
        onPress={() => setHistoryOpen(value => !value)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={small}>history</Text>
        <Svg accessible={false} width={10} height={10} viewBox="0 0 12 12">
          <Path d={historyOpen ? 'm2 4 4 4 4-4' : 'm4 2 4 4-4 4'} fill="none" stroke={ink.far} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      {historyOpen && picker.deliveries.map(delivery => {
        const state = delivery.receivedAt ? 'received' : delivery.legacy ? 'unknown' : 'pending';
        const date = delivery.sentAt ? new Date(delivery.sentAt) : null;
        return <View key={delivery.id} accessible accessibilityLabel={delivery.recipientName + ', ' + deliveryStatusLabel[state] + (date ? ', ' + date.toLocaleDateString() : '')}
          style={{ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={small}>{delivery.recipientName}</Text>
          <DeliveryMark status={state} size={14} />
          {date && <Text style={[small, { marginLeft: 'auto' }]}>{date.toLocaleDateString(undefined, {
            day: 'numeric', month: 'short', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
          })}</Text>}
        </View>;
      })}
    </View>}
    {props.entry && picker.deliveryError && <Text accessibilityLiveRegion="polite" style={[small, { marginTop: 8 }]}>
      History unavailable
    </Text>}
    {secondary.map(action => renderAction(action, 'secondary'))}
    {picker.stage === 'sent' && renderAction({ label: 'done', run: props.onClose }, 'primary')}
    {status && (picker.stage !== 'sent' || status.startsWith('Already sent')) ? <Text accessibilityLiveRegion="polite" style={[small, { marginTop: 8 }]}>{status}</Text> : null}
  </>;
  return <Modal visible animationType="slide" onRequestClose={picker.busy ? props.onClose : leave}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}><SafeAreaView style={{ flex: 1, backgroundColor: SURFACE }}>
    <SwipeBack back={leave} disabled={picker.busy} style={{ flex: 1 }} testID="contacts-swipe">
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: SURFACE }}>
      <View style={{ paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable accessibilityRole="button" onPress={picker.busy ? props.onClose : leave}
          style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', minWidth: 44 }}>
          <Text style={small}>{backLabel}</Text>
        </Pressable>
        {choosing && contacts.length > 0 && invite && renderAction(invite, 'invite')}
      </View>
      {choosing ? <>
        <View style={{ paddingHorizontal: 20 }}>
          <Text accessibilityRole="header" style={type({ size: 23, width: 96, color: ink.near })}>
            {picker.title}
          </Text>
          {contacts.length > 0 && <TextInput accessibilityLabel="Search contacts" placeholder="Search contacts"
            placeholderTextColor={ink.far} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing"
            value={query} onChangeText={value => {
              setQuery(value);
              list.current?.scrollToOffset({ offset: 0, animated: false });
            }} onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)}
            style={[actionText, { minHeight: 44, marginTop: 6, borderBottomWidth: 0.5, borderColor: rule.line }]} />}
        </View>
        <FlatList ref={list} data={rows}
          keyExtractor={action => action.contactUid!} renderItem={({ item }) => renderAction(item, 'contact')}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: 16 }}
          ListHeaderComponentStyle={{ flexGrow: searching ? 0 : 1 }}
          ListHeaderComponent={<>
            {picker.entryPreview && !searching && <View style={{ marginVertical: 8 }}>
              <SharedThoughtText text={picker.entryPreview} />
            </View>}
            {contacts.length > 0 && !searching && <ContactsEcho />}
            {picker.hint ? <Text style={[small, { marginVertical: 8 }]}>{picker.hint}</Text> : null}
          </>}
          ListEmptyComponent={contacts.length ? <Text style={[small, { marginTop: 16 }]}>No matching contacts</Text>
            : invite && picker.canInvite ? renderAction(invite, 'primary') : undefined}
          ListFooterComponent={footer} />
      </> : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: 24 }}>
        {picker.ready ? <InvitationReady {...picker.ready} busy={picker.busy} status={picker.message} /> : <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, marginBottom: 8 }}>
          {isInvitation && <Mark size={26} color={LIVE} />}
          <Text accessibilityRole="header" style={[type({ size: 17, width: 94, color: ink.near }), { flex: 1 }]}>{picker.title}</Text>
        </View>
        {picker.entryPreview ? <View style={{ marginTop: 6 }}>
          <SharedThoughtText key={picker.entryPreview} text={picker.entryPreview} />
          <View style={{ marginTop: 16 }}>
            <ThoughtEcho text={picker.entryPreview} recipient={picker.recipient} sent={picker.stage === 'sent'} />
          </View>
        </View> : null}
        {picker.hint ? <Text style={[small, { marginTop: 8 }]}>{picker.hint}</Text> : null}
        {picker.fields.map(field => <View key={field.label} style={{ marginTop: 24 }}>
          <Text style={small}>{field.label}</Text>
          <TextInput accessibilityLabel={field.label} placeholderTextColor={ink.far}
            autoCapitalize={field.label === 'Your name' ? 'words' : 'none'} autoCorrect={false}
            editable={!picker.busy} maxLength={field.maxLength} value={field.value} onChangeText={field.change}
            style={{ ...type({ size: 16, width: 94, color: ink.near }), minHeight: 48, borderBottomWidth: 1, borderColor: rule.line }} />
        </View>)}
        <View style={{ flexGrow: isInvitation ? 0 : 1, minHeight: picker.fields.length ? 8 : 20 }} />
        {otherActions.map((action, index) => renderAction(action, 'primary', index))}
        {footer}</>}
      </ScrollView>}
    </KeyboardAvoidingView>
    </SwipeBack>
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
      onTextLayout={event => setOverflows(event.nativeEvent.lines.length > 3)}>{readableLinkedText(text)}</Text>
    <Marked numberOfLines={expanded ? undefined : 3} style={textStyle} parts={parts(text)} />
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
        <SwipeBack back={props.onClose} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16, gap: 8 }}>
          <Mark size={30} />
          <Text accessibilityRole="header" style={type({ size: 17, width: 94, color: ink.near })}>contact invitation</Text>
          <Text style={type({ size: 15, width: 94, color: ink.far })}>
            {!props.configured ? 'Contact sharing is unavailable in this build.'
              : checking ? 'Checking your account…' : 'Signing in syncs your Record. You can then preview the invitation before accepting.'}
          </Text>
          {props.configured && !checking && <Pressable accessibilityRole="button" onPress={props.onSignIn}
            style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={actionText}>continue to sync</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" onPress={props.onClose} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={actionText}>not now</Text>
          </Pressable>
        </ScrollView>
        </SwipeBack>
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}
