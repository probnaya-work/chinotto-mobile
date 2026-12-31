/**
 * Settings — "this iphone".
 *
 * Reached by pulling down from under the status bar, and by nothing else. The root is a
 * quiet index rather than a system settings list: full-width actions make it usable, while
 * the privacy and Chinotto sections keep the record's more editorial rhythm.
 *
 * Sub-pages keep the same field and return to their containing settings surface.
 *
 * Export is deliberately user-initiated and sits with the Record, not routine capture.
 */

import { SwipeBack } from './Swipe';
import { useRecordTheme, useRecordAppearance } from './appearance';
import React from 'react';
import { Alert, Linking, NativeModules, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

import { Manifesto } from './Manifesto';
import { Mark } from './Mark';
import { capabilitiesFor, type PlatformCapabilities } from '../platform';
import type { SyncProvider } from '../../auth/mobileSyncIdentity';
import { MANAGE_SUBSCRIPTIONS_URL, PRIVACY_POLICY_URL } from '../../monetization/legalLinks';

import { face, type } from './type';

export type IconChoice = 'dark' | 'light';
export type SettingsPage = 'root' | 'manifesto' | 'delete' | 'notifications' | 'scheduled';

export type SettingsProps = {
  page: SettingsPage;
  onClose: () => void;
  onBack: () => void;
  onOpenNotifications?: () => void;
  notificationContent?: React.ReactNode;

  /** `on · this iphone and aleks's macbook.` — what is true, in a sentence. */
  syncLine: string;
  syncVerb: string;
  onOpenContacts?: () => void;
  onOpenSync: () => void;
  audioUsage?: string;
  restoreContent?: React.ReactNode;
  protection?: { enabled: boolean; busy: boolean; error: string | null; onToggle: () => void };
  exportBusy?: boolean;
  exportError?: string | null;
  onExport?: () => void;
  onCancelExport?: () => void;

  icon: IconChoice;
  onPickIcon: (choice: IconChoice) => void;

  micLine: string;
  micDenied: boolean;
  onOpenSystemSettings: () => void;
  onOpenQuietGuide?: () => void;
  onSeeWidget: () => void;

  analyticsOn: boolean;
  onToggleAnalytics: () => void;
  privacyOpen: boolean;
  onTogglePrivacy: () => void;

  hasAccount: boolean;
  cloudSignIns?: {
    providers: string[];
    busy: boolean;
    error: string | null;
    onLink: (provider: SyncProvider) => void;
  };
  onOpenDelete: () => void;
  onOpenManifesto: () => void;

  version: string;
  /** Null where no update check runs; then only the version is shown. */
  updateLine: string | null;

  deleteArmed: boolean;
  onDeleteStep: () => void;
  /** True while the deletion is actually running, so nothing is pressed twice. */
  deleteBusy: boolean;
  /** What went wrong, in a sentence. Null when nothing has. */
  deleteError: string | null;

  /** What this phone can do. Defaults to the platform's own answer. */
  capabilities?: PlatformCapabilities;
};



export function Settings(props: SettingsProps) {
  const { ink, agency, SURFACE } = useRecordTheme();

  const can = props.capabilities ?? capabilitiesFor(Platform.OS);
  const isNotifications = props.page === 'notifications' || props.page === 'scheduled';
  const headings: Partial<Record<SettingsPage, string>> = {
    manifesto: 'why chinotto', delete: 'account', notifications: 'this iphone', scheduled: 'notifications',
  };
  const head = headings[props.page] ?? `this ${can.deviceNoun}`;
  const backLabel = props.page === 'root' ? '‹ Record' : props.page === 'scheduled' ? '‹ notifications' : '‹ Settings';

  const back = props.page === 'root' ? props.onClose : props.onBack;
  return (
    <SwipeBack back={back} disabled={props.deleteBusy} testID="settings-swipe"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: SURFACE,
        zIndex: 4,
      }}
    >
      <View style={{ height: 54 }} />
      <View
        style={{
          paddingHorizontal: 24,
          paddingTop: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <Pressable
          onPress={back}
          accessibilityRole="button"
          hitSlop={12}
        >
          <Text style={type({ size: 14, width: 90, color: ink.far })}>{backLabel}</Text>
        </Pressable>
        <View
          style={{
            marginLeft: 'auto',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          {props.page === 'root' ? <Mark size={24} color={agency.quiet} /> : null}
          {props.page === 'root' ? null : (
            <Text style={type({ size: 12, width: 90, color: ink.meta })}>{head}</Text>
          )}
        </View>
      </View>

      {props.page === 'root' || props.page === 'manifesto' ? (
        <View style={{ flex: 1 }}>
          {/* Keep the preloaded ScrollView behind the settings on Android.
              Even a transparent native scroll view can intercept touches. */}
          <Manifesto active={props.page === 'manifesto'} />
          {props.page === 'root' ? <Root {...props} capabilities={can} /> : null}
        </View>
      ) : null}
      {props.page === 'delete' ? <DeleteAccount {...props} /> : null}
      {isNotifications ? props.notificationContent : null}
    </SwipeBack>
  );
}

function Root(props: SettingsProps & { capabilities: PlatformCapabilities }) {
  const { ink, agency, rule } = useRecordTheme();

  const appearance = useRecordAppearance();
  const can = props.capabilities;
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 18, paddingBottom: 46, gap: 21 }}
      showsVerticalScrollIndicator={false}
    >
      <Text
        style={type({ size: 26, width: 100, lineHeight: 1.12, tracking: -0.02, color: agency.quiet })}
      >
        {`this ${can.deviceNoun}`}
      </Text>

      <View>
        {can.homeWidget && props.onOpenQuietGuide ? (
          <SettingRow title="Quiet Home Screen"
            action="guide ›" onPress={props.onOpenQuietGuide} />
        ) : null}
        {can.homeWidget ? (
          <SettingRow title="Widgets" action="preview ›" onPress={props.onSeeWidget} />
        ) : null}
        {can.syncSetup ? (
          <SettingRow
            title="sync"
            detail={props.syncLine}
            action={`${props.syncVerb} ›`}
            onPress={props.onOpenSync}
          />
        ) : null}
        {props.onOpenContacts ? <SettingRow title="contacts" action="open ›" onPress={props.onOpenContacts} /> : null}
        {props.hasAccount && props.cloudSignIns?.providers.length ? (
          <CloudSignIns signIns={props.cloudSignIns} />
        ) : null}
        {props.onOpenNotifications ? (
          <SettingRow
            title="notifications"
            action="open ›"
            onPress={props.onOpenNotifications}
          />
        ) : null}
        {can.homeWidget && <HiddenAppsSettings />}
      </View>

      <View>
        <Details title="capture & sharing">
          {can.voice ? (
            <SettingRow
              title="microphone"
              detail={props.micLine}
              action={props.micDenied ? 'settings ›' : undefined}
              status={props.micDenied ? undefined : microphoneStatus(props.micLine)}
              onPress={props.micDenied ? props.onOpenSystemSettings : undefined}
            />
          ) : null}
          {can.voice ? (
            <SettingRow title="original audio" detail={props.audioUsage ?? 'measuring on this phone…'} />
          ) : null}
          <SettingRow
            title="from elsewhere"
            detail={`share sheet · send ${can.shareKinds} to chinotto from any app. it lands dated now.`}
            divider={false}
          />
        </Details>
        {(props.onExport || props.restoreContent) ? (
          <Details title="backup & restore">
            {props.onExport ? (
              <SettingRow
                title="export the record"
                detail={props.exportError ?? 'text, history and original audio. anyone with the file can read it. restored text syncs if sync is on.'}
                action={props.exportBusy ? 'cancel ›' : 'export ›'}
                onPress={props.exportBusy ? props.onCancelExport : props.onExport}
                divider={false}
              />
            ) : null}
            {props.restoreContent}
          </Details>
        ) : null}
        <Details title="appearance">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 18 }}>
            <Text style={type({ size: 15, width: 94, color: ink.near })}>app</Text>
            {(['dark', 'light'] as const).map((choice) => (
              <Pressable key={choice} accessibilityRole="button" accessibilityLabel={`${choice} appearance`}
                accessibilityState={{ selected: appearance.choice === choice }} onPress={() => appearance.choose(choice)}
                style={{ minHeight: 44, justifyContent: 'center', borderBottomWidth: appearance.choice === choice ? 1 : 0, borderBottomColor: agency.quiet }}>
                <Text style={type({ size: 15, width: 92, weight: agency.weight, color: appearance.choice === choice ? agency.ink : ink.meta })}>{choice}</Text>
              </Pressable>
            ))}
          </View>
          <SettingRow title="lift contrast" detail="stronger quiet text in bright light"
            status={appearance.contrast ? 'on' : 'off'} action={appearance.contrast ? 'turn off' : 'turn on'}
            onPress={() => appearance.setContrast(!appearance.contrast)} divider={false} />
          {appearance.error ? <Text accessibilityRole="alert" style={type({ size: 14, width: 90, color: ink.meta })}>{appearance.error}</Text> : null}
          {can.iconChoice ? (
            <View style={{ gap: 7, paddingTop: 1 }}>
              <Text style={type({ size: 12, width: 90, color: ink.meta })}>
                home screen icon
              </Text>
              <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
                {(
                  [
                    ['dark', '#141416', '#d4d3ce', '#2a2a2e'],
                    ['light', '#f2f1ec', '#1b1b1d', '#c9c9c6'],
                  ] as const
                ).map(([id, background, foreground, border]) => (
                  <Pressable
                    key={id}
                    onPress={() => props.onPickIcon(id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${id} icon`}
                    accessibilityState={{ selected: props.icon === id }}
                    hitSlop={4}
                    style={({ pressed }) => ({
                      minWidth: 60,
                      minHeight: 76,
                      alignItems: 'center',
                      gap: 5,
                      opacity: pressed ? 0.62 : 1,
                    })}
                  >
                    <View
                      style={{
                        width: 60,
                        height: 60,
                        borderRadius: 14,
                        backgroundColor: background,
                        borderWidth: 1,
                        borderColor: props.icon === id ? ink.ink : border,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Mark size={37} rung="full" color={foreground} />
                    </View>
                    <Text
                      style={type({
                        size: 11,
                        width: 90,
                        color: props.icon === id ? ink.ink : ink.meta,
                      })}
                    >
                      {id}
                    </Text>
                  </Pressable>
                ))}
                <Text
                  style={[
                    type({ size: 12, width: 90, lineHeight: 1.4, color: ink.meta }),
                    { flex: 1, paddingTop: 4 },
                  ]}
                >
                  ios tints and android themes these two on their own.
                </Text>
              </View>
            </View>
          ) : null}
        </Details>

        <Details title="privacy & protection">
          {props.protection ? (
            <SettingRow title="Face ID / Touch ID"
              detail={props.protection.error ?? 'protect reading with your device code or biometrics. capture stays open. widgets show capture only. this does not encrypt the database or exported copies.'}
              action={props.protection.busy ? 'authenticating…' : props.protection.enabled ? 'turn off ›' : 'turn on ›'}
              status={props.protection.enabled ? 'on' : 'off'}
              onPress={props.protection.busy ? undefined : props.protection.onToggle} divider={false} />
          ) : null}

          <View style={{ borderLeftWidth: 1, borderLeftColor: rule.line, paddingLeft: 13, gap: 8 }}>
            <Text style={type({ size: 15, width: 94, lineHeight: 1.45, color: ink.near })}>
              {can.privacyLine}
            </Text>
            {can.voicePrivacyLine ? (
              <Text style={type({ size: 13, width: 90, lineHeight: 1.45, color: ink.far })}>
                {can.voicePrivacyLine}
              </Text>
            ) : null}
          </View>
          <SettingRow
            title="anonymous usage"
            detail="never your words or searches"
            action={`${props.analyticsOn ? 'on' : 'off'} ›`}
            onPress={props.onToggleAnalytics}
            accessibilityRole="switch"
            checked={props.analyticsOn}
          />
          <Pressable
            onPress={props.onTogglePrivacy}
            accessibilityRole="button"
            hitSlop={4}
            style={({ pressed }) => ({
              minHeight: 44,
              alignSelf: 'flex-start',
              justifyContent: 'center',
              opacity: pressed ? 0.62 : 1,
            })}
          >
            <Text style={type({ size: 13, width: 90, weight: agency.weight, color: agency.ink })}>
              {props.privacyOpen ? 'hide the detail ↑' : 'what usage data is sent? ↓'}
            </Text>
          </Pressable>
          {/* Expands in place. The prototype forbids the timed modal this replaces. */}
          {props.privacyOpen ? (
            <View style={{ borderLeftWidth: 1, borderLeftColor: rule.line, paddingLeft: 13 }}>
              <Text style={type({ size: 13, width: 90, lineHeight: 1.5, color: ink.meta })}>
                event names and counts, screen size, and a temporary session id. your words, search
                queries and account details are excluded from usage analytics. off unless you turn it on.
              </Text>
            </View>
          ) : null}
          <SettingRow
            title="privacy policy"
            action="open ›"
            onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}
            divider={false}
          />
          {props.hasAccount ? (
            <SettingRow
              title="delete cloud account"
              detail="the record stays on your devices"
              action="continue ›"
              onPress={props.onOpenDelete}
              quietAction
              divider={false}
            />
          ) : null}
        </Details>

        <Reference voice={can.voice} />
      </View>

      <Section label="chinotto" gap={7}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Mark size={28} color={agency.quiet} />
          <Text style={type({ size: 19, width: 96, weight: 500, color: agency.quiet })}>chinotto</Text>
        </View>
        <SettingRow
          title="why chinotto"
          action="read ›"
          onPress={props.onOpenManifesto}
          divider={false}
        />
        <Text style={type({ size: 11, width: 90, color: ink.meta })}>
          {props.updateLine === null ? props.version : `${props.version} · ${props.updateLine}`}
        </Text>
        {/* A colophon, not part of the Chinotto lockup: the instrument keeps its own name. */}
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="PROBNAYA"
          accessibilityHint="Opens the laboratory website"
          onPress={() => void Linking.openURL('https://probnaya.work/').catch(() =>
            Alert.alert('Could not open the website', 'https://probnaya.work/'))}
          style={({ pressed }) => ({
            minHeight: 48,
            opacity: pressed ? 0.6 : 1,
            borderTopWidth: 1,
            borderTopColor: rule.line,
            marginTop: 5,
            marginHorizontal: -24,
            paddingTop: 14,
            paddingHorizontal: 24,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          })}
        >
          <View style={{ gap: 2 }}>
            <Text
              style={type({ size: 9, width: 76, tracking: 0.12, color: ink.far })}
            >
              AN INSTRUMENT BY
            </Text>
            <Text
              style={type({
                size: 17,
                width: 76,
                tracking: 0.11,
                color: ink.ink,
              })}
            >
              PROBNAYA
            </Text>
          </View>
          <Text
            style={[
              type({ size: 9, width: 76, lineHeight: 1.35, tracking: 0.08, color: ink.far }),
              { flex: 1, textAlign: 'right' },
            ]}
          >
            INDEPENDENT COMPUTATIONAL{`\n`}LABORATORY
          </Text>
        </Pressable>
      </Section>
    </ScrollView>
  );
}

function CloudSignIns({ signIns }: { signIns: NonNullable<SettingsProps['cloudSignIns']> }) {
  const { ink } = useRecordTheme();
  const providers = [
    { id: 'apple.com', label: 'Apple' },
    { id: 'google.com', label: 'Google' },
  ] as const;
  const linked = providers.filter(({ id }) => signIns.providers.includes(id));
  const available = providers.filter(({ id }) => !signIns.providers.includes(id));
  return (
    <>
      <SettingRow title="connected sign-ins" detail={linked.map(({ label }) => label).join(' · ')} />
      {available.map(({ id, label }) => (
        <SettingRow
          key={id}
          title={`link ${label}`}
          detail="use this sign-in for the same cloud record"
          action={signIns.busy ? 'connecting…' : 'connect ›'}
          onPress={signIns.busy ? undefined : () => signIns.onLink(id)}
        />
      ))}
      {signIns.error ? <Text selectable style={type({ size: 14, width: 90, color: ink.far })}>{signIns.error}</Text> : null}
    </>
  );
}

function HiddenAppsSettings() {
  const [configured, setConfigured] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const { ink } = useRecordTheme();
  React.useEffect(() => {
    let mounted = true;
    NativeModules.QuietAppsModule?.previouslyConfigured?.().then((value: boolean) => {
      if (mounted) setConfigured(value);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  if (!configured) return null;
  return <View>
    <SettingRow title="hidden apps" detail="Review apps hidden with Chinotto or turn hiding off."
      action="manage ›" onPress={async () => {
        setFailed(false);
        try { await NativeModules.QuietAppsModule.open(); } catch { setFailed(true); }
      }} />
    {failed && <Text accessibilityRole="alert" style={type({ size: 14, width: 94, color: ink.near })}>
      Couldn’t open hidden apps. Try again.
    </Text>}
  </View>;
}

const referenceLines = [
  { label: '/ find', detail: 'type / and words in capture; the record narrows as you type.' },
  {
    label: 'voice',
    detail: 'hold and release to keep, or tap for hands-free. slide up to lock; discard cancels.',
  },
  { label: 'continue', detail: 'add a thought with its own date.' },
  { label: 'correct', detail: 'change wording; date and earlier wording stay.' },
  {
    label: 'dates',
    detail: 'type march 2024 or 2019, then Done. tap an older date label for years and months.',
  },
  { label: 'settings', detail: 'pull down from the mark below the status bar.' },
] as const;

function Details({ title, accessibilityLabel, children }: {
  title: string; accessibilityLabel?: string; children: React.ReactNode;
}) {
  const { ink, rule } = useRecordTheme();
  const [open, setOpen] = React.useState(false);
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: rule.hair }}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title}
        accessibilityState={{ expanded: open }} onPress={() => setOpen(value => !value)}
        style={({ pressed }) => ({ minHeight: 48, paddingVertical: 8, flexDirection: 'row',
          gap: 12, alignItems: 'center', opacity: pressed ? 0.62 : 1 })}>
        <Text style={[type({ size: 16, width: 96, color: ink.ink }), { flex: 1 }]}>{title}</Text>
        <Text accessible={false} style={type({ size: 15, width: 94, color: ink.far })}>{open ? '−' : '+'}</Text>
      </Pressable>
      {/* Keep an archive picker or restore preview alive while its section is folded. */}
      <View style={{ display: open ? 'flex' : 'none', gap: 7, paddingBottom: 12 }}
        accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
        {children}
      </View>
    </View>
  );
}

function Reference({ voice }: { voice: boolean }) {
  const { ink, agency, rule } = useRecordTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width <= 350 || fontScale >= 1.3;
  const lines = voice ? referenceLines : referenceLines.filter(line => line.label !== 'voice');

  return (
    <Details title="using chinotto" accessibilityLabel="using chinotto reference">
      <View style={{ paddingTop: 5, paddingBottom: 4 }}>
        {lines.map((line, index) => (
          <View
            key={line.label}
            accessible
            accessibilityLabel={`${line.label}. ${line.detail}`}
            style={{
              flexDirection: stacked ? 'column' : 'row',
              gap: stacked ? 3 : 13,
              paddingVertical: 10,
              borderBottomWidth: index === lines.length - 1 ? 0 : 1,
              borderBottomColor: rule.hair,
            }}
          >
            <Text
              style={[
                type({ size: 13, width: 90, weight: agency.weight, color: agency.quiet }),
                stacked ? null : { width: 82 },
              ]}
            >
              {line.label}
            </Text>
            <Text
              style={[
                type({ size: 12, width: 90, lineHeight: 1.45, color: ink.far }),
                stacked ? null : { flex: 1 },
              ]}
            >
              {line.detail}
            </Text>
          </View>
        ))}
      </View>
    </Details>
  );
}

function microphoneStatus(line: string): string | undefined {
  if (line === 'allowed.') return 'allowed';
  return undefined;
}

export function SettingRow({
  title,
  detail,
  action,
  status,
  onPress,
  divider = true,
  quietAction = false,
  accessibilityRole = 'button',
  checked,
  disabled = false,
  accessibilityHint,
}: {
  title: string;
  detail?: string;
  action?: string;
  status?: string;
  onPress?: () => void;
  divider?: boolean;
  quietAction?: boolean;
  accessibilityRole?: 'button' | 'switch';
  checked?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
}) {
  const { ink, agency, rule } = useRecordTheme();

  const content = (
    <>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={type({ size: 16, width: 96, color: ink.ink })}>{title}</Text>
        {detail ? (
          <Text style={type({ size: 12, width: 90, lineHeight: 1.4, color: ink.meta })}>
            {detail}
          </Text>
        ) : null}
      </View>
      {action ? (
        <Text
          style={type({
            size: 13,
            width: 90,
            weight: agency.weight,
            color: quietAction ? agency.quiet : agency.ink,
          })}
        >
          {action}
        </Text>
      ) : null}
      {status ? (
        <Text style={type({ size: 13, width: 90, color: ink.far })}>{status}</Text>
      ) : null}
    </>
  );
  const style = {
    minHeight: 50,
    paddingVertical: 7,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 14,
    borderBottomWidth: divider ? 1 : 0,
    borderBottomColor: rule.hair,
  };

  if (!onPress) return <View style={style}>{content}</View>;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={`${title}${action ? `, ${action}` : ''}`}
      accessibilityHint={accessibilityHint}
      accessibilityState={checked !== undefined || disabled ? { checked, disabled } : undefined}
      style={({ pressed }) => [style, { opacity: pressed || disabled ? 0.62 : 1 }]}
    >
      {content}
    </Pressable>
  );
}

export function Section({
  label,
  gap = 8,
  children,
}: {
  label: string;
  gap?: number;
  children: React.ReactNode;
}) {
  const { ink } = useRecordTheme();
  const sectionLabel = {
  fontFamily: face(90),
  fontSize: 10,
  letterSpacing: 0.6,
  textTransform: 'uppercase' as const,
  color: ink.far,
};

  return (
    <View style={{ gap }}>
      <Text style={sectionLabel}>{label}</Text>
      {children}
    </View>
  );
}

/**
 * Deleting the cloud account.
 *
 * Two steps, in place — never a system alert. The copy is precise about what goes and what
 * stays, because the thing most likely to be misread here is that the record itself is at
 * risk. It is not: only the copy in the cloud goes.
 */
function DeleteAccount(props: SettingsProps) {
  const { ink, agency, rule, SURFACE } = useRecordTheme();
  const body = type({ size: 16, width: 94, lineHeight: 1.4, color: ink.near });

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 30, paddingBottom: 60, gap: 18 }}
      showsVerticalScrollIndicator={false}
    >
      <Text
        style={type({ size: 22, width: 100, lineHeight: 1.3, tracking: -0.01, color: ink.ink })}
      >
        delete the cloud account?
      </Text>
      <Text style={body}>
        deletes your cloud Record, account and contact connections. local Records, exported files
        and copies other people received will stay.
      </Text>
      <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.meta })}>
        deleting your account won’t cancel a subscription. cancel it in your store to stop renewal.
      </Text>
      <Pressable accessibilityRole="link" style={{minHeight:44,justifyContent:'center'}}
        onPress={() => void Linking.openURL(MANAGE_SUBSCRIPTIONS_URL).catch(() => Alert.alert('Open subscriptions in your store.'))}>
        <Text style={body}>manage subscriptions ›</Text>
      </Pressable>
      {props.deleteArmed ? (
        <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.far })}>
          {props.capabilities?.systemName === 'android'
            ? 'this can’t be undone. Google will ask you to sign in once more.'
            : 'this can’t be undone. apple will ask you to sign in once more.'}
        </Text>
      ) : null}
      {props.deleteError ? (
        <Text style={type({ size: 14, width: 90, lineHeight: 1.4, color: ink.far })}>
          {props.deleteError}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
        <Pressable
          onPress={props.deleteBusy ? undefined : props.onDeleteStep}
          disabled={props.deleteBusy}
          accessibilityRole="button"
          style={{
            flex: 1,
            opacity: props.deleteBusy ? 0.5 : 1,
            minHeight: 56,
            paddingVertical: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'transparent',
            borderWidth: 1,
            borderColor: props.deleteArmed ? agency.quiet : ink.faint,
          }}
        >
          <Text
            style={{
              fontFamily: face(92),
              fontSize: 16,
              color: props.deleteArmed ? SURFACE : ink.near,
            }}
          >
            {props.deleteBusy
              ? 'deleting…'
              : props.deleteArmed
                ? 'delete for good'
                : 'delete the account'}
          </Text>
        </Pressable>
        <Pressable
          onPress={props.onBack}
          accessibilityRole="button"
          style={{
            minHeight: 56,
            paddingVertical: 10,
            paddingHorizontal: 22,
            borderWidth: 1,
            borderColor: rule.line,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: face(92, { weight: agency.weight }), fontSize: 16, color: agency.ink }}>
            keep it
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

/** The sentences settings uses to say what is true. Kept together so they read as a set. */
export const settingsCopy = {
  sync(state: {
    on: boolean;
    offline: boolean;
    pending: number;
    error: boolean;
    deviceListReady?: boolean;
    otherDevice: string | null;
  }): string {
    if (state.error) return 'stopped · this phone’s sign-in expired.';
    if (!state.on) return 'off on this phone.';
    if (state.offline) return `on · offline, ${state.pending} waiting.`;
    if (state.deviceListReady === false) return 'on · checking devices.';
    if (/^(this )?iphone$/i.test(state.otherDevice ?? '')) return 'on · this iphone is connected.';
    return state.otherDevice ? `on · this iphone and ${state.otherDevice}.` : 'on · only this iphone so far.';
  },
  syncVerb(state: { on: boolean; error: boolean }): string {
    if (state.error) return 'fix';
    return state.on ? 'manage' : 'set up';
  },
  microphone(permission: 'granted' | 'ask' | 'denied', system: 'ios' | 'android' = 'ios'): string {
    if (permission === 'denied') return 'off for chinotto.';
    if (permission === 'ask') return `not asked yet · ${system} asks the first time you tap the circle.`;
    return 'allowed.';
  },
};
