import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { setStringAsync } from 'expo-clipboard';
import Svg, { Path } from 'react-native-svg';
import { type } from './type';
import { useRecordTheme } from './appearance';
import { useReducedMotion } from './Edge';
import { chinottoContour, ThoughtContour } from './ThoughtEcho';

type Props = {
  name: string;
  busy: boolean;
  status: string;
  share: () => void;
  link: string;
  revoke: () => void;
};

export function InvitationReady({ name, busy, status, share, link, revoke }: Props) {
  const { ink, agency, LIVE, rule } = useRecordTheme();
  const reduced = useReducedMotion();
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    const ok = await setStringAsync(link).catch(() => false);
    setCopied(ok);
    setError(!ok);
  }
  const small = type({ size: 13, width: 94, color: ink.far, lineHeight: 1.35 });
  const primary = type({ size: 16, width: 96, color: agency.ink });
  const symbol = (copying: boolean) => <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
    <Path d={copying ? 'M8 8H20V21H8Z M4 16H3V3H15V4' : 'M12 15V3M7 8L12 3L17 8M5 11H3V21H21V11H19'}
      stroke={copying ? ink.far : LIVE} strokeWidth={1.35} fill="none" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>;
  return <View style={{ flexGrow: 1, alignSelf: 'center', width: '100%', maxWidth: 470 }}>
    <View style={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 16, paddingBottom: 44 }}>
      <View style={{ width: '100%', maxWidth: 204 }}>
        <ThoughtContour {...chinottoContour} reduced={reduced} />
      </View>
      <Text accessibilityRole="header" style={[type({ size: 22, width: 96, tracking: -.018, lineHeight: 1.2, color: ink.ink }),
        { textAlign: 'center', marginTop: 20 }]}>Your invitation is ready</Text>
      <Text style={{ ...type({ size: 14, width: 94, italic: true, color: LIVE, lineHeight: 1.3 }),
        textAlign: 'center', marginTop: 7 }}>from {name}</Text>
    </View>
    <View style={{ gap: 16 }}>
      <Text style={small}>{confirm ? 'Revoke this invitation? The link will stop working.' :
        'One person can accept within seven days.\nAnyone with the link can see your name.'}</Text>
      <View style={{ borderTopWidth: 1, borderColor: rule.line }}>
        <Pressable accessibilityRole="button" disabled={busy} onPress={confirm ? () => setConfirm(false) : share}
          style={({ pressed }) => ({ minHeight: 54, flexDirection: 'row', gap: 12, alignItems: 'center',
            justifyContent: 'space-between', opacity: pressed || busy ? .55 : 1 })}>
          <Text style={[primary, { flexShrink: 1 }]}>{confirm ? 'Keep link' : 'Share invitation link'}</Text>
          {!confirm && symbol(false)}
        </Pressable>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 }}>
          {!confirm && <Pressable accessibilityRole="button" disabled={busy} onPress={copy}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, opacity: pressed || busy ? .55 : 1 })}>
            {symbol(true)}<Text accessibilityLiveRegion="polite" style={[small, copied && { color: LIVE }]}>{copied ? 'Link copied' : 'Copy link'}</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" disabled={busy} onPress={confirm ? revoke : () => setConfirm(true)}
            style={({ pressed }) => ({ justifyContent: 'center', minHeight: 46, opacity: pressed || busy ? .55 : 1 })}>
            <Text style={small}>{confirm ? 'Revoke invitation' : 'Revoke link'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
    {error && <Text accessibilityLiveRegion="polite" style={small}>Couldn’t copy the link. Try sharing it instead.</Text>}
    {!!status && <Text accessibilityLiveRegion="polite" style={small}>{status}</Text>}
  </View>;
}
