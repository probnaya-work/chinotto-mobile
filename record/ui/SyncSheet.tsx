/**
 * Sync: one sheet, every state.
 *
 * Six of them, and the sheet is the same sheet throughout — off, choosing a plan, signing in,
 * connecting, on (with or without another device, online or offline), sign-in expired, and
 * one moment worded twice. Nothing here is a separate screen, because they are all the same
 * question seen at different moments.
 *
 * The conflict state is the one that matters most and is easiest to get wrong. **Both
 * wordings are kept and neither is chosen for you.** The record goes on showing the local
 * one until somebody says otherwise, and whichever is not shown stays under the moment as
 * earlier wording. The legacy contract carries no wording history, so which came first is
 * genuinely unknown — which is exactly why this asks instead of resolving.
 */

import { useRecordTheme } from './appearance';
import React from 'react';
import { Image, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { AppleAuthenticationButton, AppleAuthenticationButtonStyle, AppleAuthenticationButtonType } from 'expo-apple-authentication';
import { useFonts } from 'expo-font';

import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from '../../monetization/legalLinks';
import { dayLabel, fmtTime, sameDay } from '../model/time';

import { face, type } from './type';

export type SyncState =
  | 'off'
  | 'plan'
  | 'sign-in'
  | 'connecting'
  | 'checking'
  | 'revoked'
  | 'on'
  | 'error';

export type SyncDevice = {
  id: string;
  name: string;
  /** `now`, `a moment ago`, `last seen 16:38`. Never invented. */
  lastSeen: string;
  isThisDevice: boolean;
};

export type WordingConflict = {
  fragmentId: string;
  localText: string;
  remoteText: string;
  localLabel: string;
  remoteLabel: string;
  shows: 'local' | 'remote';
};

export type SyncSheetProps = {
  state: SyncState;
  offline: boolean;
  pending: number;
  onClose: () => void;

  plans: { id: string; name: string; price: string; note: string }[];
  chosenPlan: string;
  onPickPlan: (id: string) => void;
  planCta: string;
  onContinueWithPlan: () => void;
  onRestore: () => void;
  errorMessage: string | null;
  pendingWarning?: string | null;

  onContinueWithSignIn: (provider?: 'apple' | 'google') => void;
  provider?: 'apple' | 'google' | 'both';
  connectingLine: string;

  devices: SyncDevice[];
  deviceNoun: string;
  deviceListReady: boolean;
  justEnabled: boolean;
  linkCopyLabel: string;
  onCopyLink: () => void;
  confirming: 'device' | 'stop' | null;
  confirmingDeviceName: string | null;
  onAskRemoveDevice: (id: string) => void;
  onRemoveDevice: () => void;
  onAskStop: () => void;
  onStop: () => void;
  onCancelConfirm: () => void;

  conflict: WordingConflict | null;
  onKeepWording: (which: 'local' | 'remote') => void;
  onSettleConflict: () => void;

  onSignInAgain: () => void;
  errorWhen: string;
};



/**
 * A standalone link that can actually be hit.
 *
 * Fourteen-point text is about twenty points tall, and `restore a purchase` is on the one
 * surface where missing costs somebody money or a subscription they already own. The padding
 * grows the touch target to the platform's forty-four; the negative margin gives the space
 * back, so nothing moves. Links that sit *inside* a sentence are left alone — they belong to
 * the line they are in, and cannot be boxed without breaking it.
 */
const linkPad = { paddingVertical: 12, marginVertical: -12 } as const;

export function SyncSheet(props: SyncSheetProps) {
  const { ink, rule, SURFACE, veil } = useRecordTheme();

  const pendingLine = props.pending === 1 ? '1 moment is' : `${props.pending} moments are`;

  return (
    <Pressable
      onPress={props.onClose}
      accessible={false}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: veil,
        zIndex: 7,
        justifyContent: 'flex-end',
      }}
    >
      <Pressable
        // The sheet itself does not close when tapped; only the field behind it does.
        onPress={() => {}}
        accessible={false}
        accessibilityViewIsModal
        style={{
          backgroundColor: SURFACE,
          borderTopWidth: 1,
          borderTopColor: rule.line,
          paddingHorizontal: 24,
          paddingTop: 20,
          paddingBottom: 40,
          maxHeight: '88%',
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 20,
          }}
        >
          <Text style={type({ size: 12, width: 90, color: ink.meta })}>sync</Text>
          <Pressable accessibilityRole="button" onPress={props.onClose} hitSlop={8}>
            <Text style={type({ size: 14, width: 90, color: ink.far })}>close</Text>
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false}>
          {props.conflict ? (
            <Conflict {...props} conflict={props.conflict} />
          ) : props.state === 'plan' || props.state === 'off' ? (
            <Plan {...props} />
          ) : props.state === 'sign-in' ? (
            <SignIn {...props} />
          ) : props.state === 'connecting' ? (
            <Connecting {...props} />
          ) : props.state === 'checking' || props.state === 'revoked' ? (
            <View style={{ gap: 18 }}>
              <Text style={type({ size: 18, width: 94, color: ink.ink })}>
                {props.state === 'revoked' ? 'this phone was removed.' : 'waiting to verify this phone.'}
              </Text>
              <Text style={type({ size: 15, width: 94, color: ink.near })}>
                your record stays here. you can still capture and find.
              </Text>
              <Text onPress={props.onStop} style={type({ size: 15, width: 94, color: ink.far })}>
                sign out on this phone
              </Text>
            </View>
          ) : props.state === 'error' ? (
            <SignInExpired {...props} pendingLine={pendingLine} />
          ) : (
            <On {...props} pendingLine={pendingLine} />
          )}
        </ScrollView>
      </Pressable>
    </Pressable>
  );
}

function Plan(props: SyncSheetProps) {
  const { ink, agency, rule } = useRecordTheme();
  const body = type({ size: 16, width: 94, lineHeight: 1.4, color: ink.near });
  const quiet = type({ size: 14, width: 90, lineHeight: 1.4, color: ink.meta });

  return (
    <View style={{ gap: 18 }}>
      <Text
        style={type({ size: 22, width: 100, lineHeight: 1.3, tracking: -0.01, color: ink.ink })}
      >
        the record can follow you to your mac.
      </Text>
      <Text style={body}>
        local by default. sync is the one thing chinotto charges for — it pays for the server
        the record travels through.
      </Text>

      <View style={{ gap: 10 }}>
        {props.plans.map((plan) => (
          <Pressable
            key={plan.id}
            onPress={() => props.onPickPlan(plan.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: props.chosenPlan === plan.id }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              minHeight: 52,
              paddingVertical: 8,
              paddingHorizontal: 16,
              borderWidth: 1,
              borderColor: props.chosenPlan === plan.id ? agency.ink : rule.line,
            }}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderWidth: 1,
                borderColor: ink.meta,
                backgroundColor: props.chosenPlan === plan.id ? agency.ink : 'transparent',
              }}
            />
            <Text style={type({ size: 16, width: 94, color: ink.ink })}>{plan.name}</Text>
            <Text style={quiet}>{plan.note}</Text>
            <Text
              style={[type({ size: 16, width: 94, color: ink.ink }), { marginLeft: 'auto' }]}
            >
              {plan.price}
            </Text>
          </Pressable>
        ))}
      </View>

      <Filled label={props.planCta} onPress={props.onContinueWithPlan} />

      <View style={{ flexDirection: 'row', gap: 18, flexWrap: 'wrap' }}>
        <Text onPress={props.onRestore} style={[quiet, linkPad]}>
          restore a purchase
        </Text>
        <Text
          onPress={() => void Linking.openURL(TERMS_OF_USE_URL)}
          accessibilityRole="link"
          style={[quiet, linkPad]}
        >
          terms
        </Text>
        <Text
          onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}
          accessibilityRole="link"
          style={[quiet, linkPad]}
        >
          privacy
        </Text>
        <Text onPress={props.onClose} style={[quiet, linkPad, { marginLeft: 'auto' }]}>
          not now
        </Text>
      </View>

      {props.errorMessage ? (
        <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.far })}>
          {props.errorMessage}
        </Text>
      ) : null}
    </View>
  );
}

function SignIn(props: SyncSheetProps) {
  const { ink } = useRecordTheme();
  const body = type({ size: 16, width: 94, lineHeight: 1.4, color: ink.near });
  const quiet = type({ size: 14, width: 90, lineHeight: 1.4, color: ink.meta });
  const google = props.provider === 'google';
  const both = props.provider === 'both';

  return (
    <View style={{ gap: 18 }}>
      <Text
        style={type({ size: 22, width: 100, lineHeight: 1.3, tracking: -0.01, color: ink.ink })}
      >
        {google || both ? 'take your record with you.' : 'one sign-in, so the mac knows it’s you.'}
      </Text>
      <Text style={body}>
        {google || both
          ? 'sync sends your words, dates and links to your cloud record. recordings stay on this phone.'
          : 'apple id only. chinotto never sees a password, and the record is tied to nothing else.'}
      </Text>
      {google ? (
        <Text style={quiet}>already sync with Apple? link Google to your Record on your iPhone or Mac first.</Text>
      ) : null}
      {both ? (
        <Text style={quiet}>use the sign-in you already use for this Record. you can link another in settings.</Text>
      ) : null}
      {google || both ? (
        <View style={{ gap: 8 }}>
          {both ? <AppleSignIn onPress={() => props.onContinueWithSignIn('apple')} /> : null}
          <GoogleSignIn onPress={() => props.onContinueWithSignIn('google')} />
        </View>
      ) : <Filled label="continue with apple" onPress={() => props.onContinueWithSignIn('apple')} />}
      {props.errorMessage ? (
        <Text selectable accessibilityRole="alert" style={[quiet, { color: ink.far }]}>
          {props.errorMessage}
        </Text>
      ) : null}
      <Text onPress={props.onClose} style={quiet}>
        not now
      </Text>
    </View>
  );
}

const providerButton = { minHeight: 48, borderRadius: 4, borderWidth: 1 } as const;
const googleSignInFont = { 'GoogleSans-Medium': require('../../assets/auth/GoogleSans-Medium.ttf') };

function AppleSignIn({ onPress }: { onPress: () => void }) {
  const { mode } = useRecordTheme();
  const dark = mode === 'dark';
  return (
    <View style={{ ...providerButton, borderColor: dark ? '#8E918F' : '#747775' }}>
      <AppleAuthenticationButton
        buttonType={AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={dark ? AppleAuthenticationButtonStyle.BLACK : AppleAuthenticationButtonStyle.WHITE}
        cornerRadius={3}
        style={{ height: providerButton.minHeight - 2 }}
        onPress={onPress}
      />
    </View>
  );
}

function GoogleSignIn({ onPress }: { onPress: () => void }) {
  const { mode } = useRecordTheme();
  const dark = mode === 'dark';
  const [fontReady] = useFonts(googleSignInFont);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      onPress={onPress}
      style={({ pressed }) => ({
        ...providerButton,
        backgroundColor: dark ? '#131314' : '#FFFFFF',
        borderColor: dark ? '#8E918F' : '#747775',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 8,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Image
        source={require('../../assets/auth/google-g.png')}
        accessible={false}
        resizeMode="contain"
        style={{ width: 18, height: 18 }}
      />
      <Text style={{
        flexShrink: 1,
        fontFamily: fontReady ? 'GoogleSans-Medium' : undefined,
        fontSize: 14,
        lineHeight: 20,
        color: dark ? '#E3E3E3' : '#1F1F1F',
      }}>
        Continue with Google
      </Text>
    </Pressable>
  );
}

function Connecting(props: SyncSheetProps) {
  const { ink } = useRecordTheme();
  const body = type({ size: 16, width: 94, lineHeight: 1.4, color: ink.near });
  const quiet = type({ size: 14, width: 90, lineHeight: 1.4, color: ink.meta });

  return (
    <View style={{ gap: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ width: 6, height: 6, backgroundColor: ink.meta }} />
          ))}
        </View>
        <Text style={body}>{props.connectingLine}</Text>
      </View>
      {/* Capture never waits on the network, and the sheet says so rather than spinning. */}
      <Text style={quiet}>
        the record leaves the phone in the background. you can keep writing.
      </Text>
    </View>
  );
}

function On(props: SyncSheetProps & { pendingLine: string }) {
  const { ink, agency, LIVE } = useRecordTheme();
  const body = type({ size: 16, width: 94, lineHeight: 1.4, color: ink.near });
  const quiet = type({ size: 14, width: 90, lineHeight: 1.4, color: ink.meta });

  const others = props.devices.filter((d) => !d.isThisDevice);
  const head = props.offline ? 'sync is on. the phone is offline.' : 'sync is on.';
  const showSetupHelp = !props.offline && props.justEnabled && props.deviceListReady && others.length === 0;

  return (
    <View style={{ gap: 18 }}>
      <Text
        style={type({ size: 22, width: 100, lineHeight: 1.3, tracking: -0.01, color: ink.ink })}
      >
        {head}
      </Text>
      <Text style={body}>
        {props.offline
          ? 'everything you leave still lands here first.'
          : 'new moments go across in the background. nothing here waits on it.'}
      </Text>

      {props.offline ? (
        <Text style={quiet}>
          {`offline · ${props.pendingLine} waiting on the phone. they go the moment you’re back; nothing needs you.`}
        </Text>
      ) : props.pending > 0 ? (
        <Text style={quiet}>{`${props.pendingLine} waiting to sync.`}</Text>
      ) : null}
      {props.pendingWarning ? <Text style={quiet}>{props.pendingWarning}</Text> : null}

      {showSetupHelp ? (
        <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.far })}>
          {'on another device, open chinotto › settings › sync and use the same sign-in, or go to '}
          <Text style={{ color: ink.ink }}>getchinotto.app/sync</Text>
          {' · '}
          <Text onPress={props.onCopyLink} style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}>
            {props.linkCopyLabel}
          </Text>
        </Text>
      ) : null}

      <View style={{ gap: 10, paddingTop: 8 }}>
        <Text
          style={{
            fontFamily: face(90),
            fontSize: 10,
            letterSpacing: 0.6,
            textTransform: 'uppercase',
            color: ink.meta,
          }}
        >
          devices registered for sync
        </Text>
        {props.devices.map((device) => (
          <View key={device.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 6,
                height: 6,
                backgroundColor: device.isThisDevice ? LIVE : ink.meta,
              }}
            />
            <Text style={[type({ size: 16, width: 94, color: ink.near }), { flexShrink: 1 }]}>
              {device.isThisDevice ? `this ${props.deviceNoun}` : device.name}
            </Text>
            <Text style={quiet}>{device.lastSeen}</Text>
            {!device.isThisDevice ? (
              <Text
                onPress={() => props.onAskRemoveDevice(device.id)}
                style={[quiet, { marginLeft: 'auto', color: agency.quiet, fontFamily: face(90, { weight: agency.weight }) }]}
              >
                remove
              </Text>
            ) : null}
          </View>
        ))}
        {!props.deviceListReady ? <Text style={quiet}>checking devices…</Text> : null}
        {props.deviceListReady && others.length === 0 && !props.justEnabled ? (
          <Text style={quiet}>no other device yet.</Text>
        ) : null}
        {props.confirming === 'device' ? (
          <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.far })}>
            {`remove ${props.confirmingDeviceName ?? 'it'} from this record? what’s already on it stays; it just stops receiving. `}
            <Text onPress={props.onRemoveDevice} style={{ color: agency.quiet, fontFamily: face(90, { weight: agency.weight }) }}>
              remove
            </Text>
            {' · '}
            <Text onPress={props.onCancelConfirm} style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}>
              keep
            </Text>
          </Text>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', gap: 18, paddingTop: 8 }}>
        <Text onPress={props.onAskStop} style={[quiet, linkPad, { color: agency.quiet, fontFamily: face(90, { weight: agency.weight }) }]}>
          stop syncing on this phone
        </Text>
        <Text onPress={props.onClose} style={[quiet, linkPad, { marginLeft: 'auto', color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }]}>
          done
        </Text>
      </View>

      {props.confirming === 'stop' ? (
        <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.far })}>
          {'stop syncing on this phone? the record stays here in full — it just stops travelling. '}
          <Text onPress={props.onStop} style={{ color: agency.quiet, fontFamily: face(90, { weight: agency.weight }) }}>
            stop
          </Text>
          {' · '}
          <Text onPress={props.onCancelConfirm} style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}>
            keep syncing
          </Text>
        </Text>
      ) : null}
    </View>
  );
}

function SignInExpired(props: SyncSheetProps & { pendingLine: string }) {
  const { ink } = useRecordTheme();
  const body = type({ size: 16, width: 94, lineHeight: 1.4, color: ink.near });
  const quiet = type({ size: 14, width: 90, lineHeight: 1.4, color: ink.meta });

  return (
    <View style={{ gap: 18 }}>
      <Text
        style={type({ size: 22, width: 100, lineHeight: 1.3, tracking: -0.01, color: ink.ink })}
      >
        sync stopped.
      </Text>
      {/* Says what was NOT lost first, because that is the question being asked. */}
      <Text style={body}>
        {props.provider === 'google'
          ? `this phone’s sign-in expired ${props.errorWhen}. ${props.pendingLine} waiting here until you reconnect.`
          : `this phone’s sign-in expired ${props.errorWhen}. nothing was lost — ${props.pendingLine} waiting here, and the mac kept going.`}
      </Text>
      <Filled label="sign in again" onPress={props.onSignInAgain} />
      <Text onPress={props.onAskStop} style={[quiet, linkPad]}>
        or stop syncing on this phone
      </Text>
    </View>
  );
}

function Conflict(props: SyncSheetProps & { conflict: WordingConflict }) {
  const { ink, agency, rule } = useRecordTheme();
  const body = type({ size: 16, width: 94, lineHeight: 1.4, color: ink.near });
  const quiet = type({ size: 14, width: 90, lineHeight: 1.4, color: ink.meta });

  const sides = [
    {
      id: 'local' as const,
      head: props.conflict.localLabel,
      text: props.conflict.localText,
    },
    {
      id: 'remote' as const,
      head: props.conflict.remoteLabel,
      text: props.conflict.remoteText,
    },
  ];

  return (
    <View style={{ gap: 18 }}>
      <Text
        style={type({ size: 22, width: 100, lineHeight: 1.3, tracking: -0.01, color: ink.ink })}
      >
        one moment was worded twice
      </Text>
      <Text style={body}>
        you corrected the same moment on both devices while they were apart. both wordings are
        here; neither was thrown away.
      </Text>

      {sides.map((side) => (
        <View
          key={side.id}
          style={{
            gap: 5,
            paddingLeft: 14,
            borderLeftWidth: 2,
            borderLeftColor: props.conflict.shows === side.id ? agency.ink : rule.line,
          }}
        >
          <Text style={type({ size: 12, width: 90, color: ink.meta })}>{side.head}</Text>
          <Text style={type({ size: 16, width: 94, lineHeight: 1.35, color: ink.near })}>
            {side.text}
          </Text>
          {props.conflict.shows === side.id ? (
            <Text style={quiet}>shown in the record now</Text>
          ) : (
            <Text
              onPress={() => props.onKeepWording(side.id)}
              style={[quiet, { color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }]}
            >
              show this one instead
            </Text>
          )}
        </View>
      ))}

      <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.far })}>
        <Text onPress={props.onSettleConflict} style={{ color: agency.ink, fontFamily: face(90, { weight: agency.weight }) }}>
          that’s settled
        </Text>
        {' · the other stays under the moment as earlier wording.'}
      </Text>
    </View>
  );
}

function Filled({ label, onPress }: { label: string; onPress: () => void }) {
  const { agency } = useRecordTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{
        minHeight: 56,
        paddingVertical: 10,
        backgroundColor: agency.ink,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text
        style={{
          fontFamily: face(92, { weight: agency.weight }),
          fontSize: 16,
          color: agency.ground,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * How long ago a device was last heard from.
 *
 * Only ever says what is known. A device that has never checked in has no last-seen, and the
 * row is not drawn rather than claiming "a moment ago".
 */
export function lastSeenLabel(lastSeenAt: number | null, now: number): string | null {
  if (lastSeenAt === null) return null;
  const delta = now - lastSeenAt;
  if (delta < 90_000) return 'now';
  if (delta < 3 * 60_000) return 'a moment ago';
  if (delta < 3600_000) return `${Math.round(delta / 60_000)} minutes ago`;
  return `last seen ${sameDay(lastSeenAt, now) ? fmtTime(lastSeenAt) : dayLabel(lastSeenAt, now)}`;
}
