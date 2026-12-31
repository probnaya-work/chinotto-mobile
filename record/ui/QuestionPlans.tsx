import React, { useEffect, useRef, useState } from 'react';
import { Platform, Linking, Pressable, Text, View } from 'react-native';
import { MANAGE_SUBSCRIPTIONS_URL, PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from '../../monetization/legalLinks';
import type { ChinottoPackageKind } from '../../src/services/purchases/constants';
import type { ChinottoPaywallPackage } from '../../src/services/purchases/offerings';
import { activatePro, canBuyPro, loadAiPlans } from '../aiPlans';
import { questionAllowance, type Allowance } from '../askThought';
import { planRows, defaultPlan } from '../paywall';
import { useRecordTheme } from './appearance';
import { Mark } from './Mark';
import { type } from './type';

// The two beta clients share the sandbox allowance endpoint. Play billing itself
// depends on the Google account and payment method selected at checkout.
export function billingTestLabel(status?: Allowance | null) {
  if (status?.appleSandbox) return 'Apple Sandbox';
  if (process.env.EXPO_PUBLIC_CHINOTTO_AI_TESTFLIGHT !== '1') return '';
  return Platform.OS === 'android' ? 'Play test' : 'TestFlight';
}

export function resetDate(status: Allowance) {
  return new Date(status.resetsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function QuestionPlans({ status, refresh, onBusyChange }: {
  status: Allowance;
  refresh: (s: Allowance) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const testLabel = billingTestLabel(status);
  const playTest = testLabel === 'Play test';
  const { ink, rule, LIVE } = useRecordTheme();
  const [expanded, setExpanded] = useState(false);
  const [plans, setPlans] = useState<ChinottoPaywallPackage[] | null>(null);
  const [chosen, choose] = useState<ChinottoPackageKind | null>(null);
  const [verifying, setVerifying] = useState(false);
  const rows = planRows(plans ?? []);
  const selected = rows.find(row => row.id === chosen);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onBusyChange?.(false); };
  }, [onBusyChange]);
  const small = type({ size: 13, width: 94, color: ink.far, lineHeight: 1.4 });
  const action = type({ size: 15, width: 96, color: LIVE });
  const touch = { minHeight: 46, justifyContent: 'center' } as const;

  async function perform(kind: ChinottoPackageKind | 'show' | 'restore' | 'refresh') {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setNotice('');
    try {
      if (kind === 'show') {
        setExpanded(true);
        const offers = await loadAiPlans();
        if (mounted.current) {
          setPlans(offers);
          choose(defaultPlan(planRows(offers)));
        }
        return;
      }
      if (kind !== 'refresh') {
        const result = await activatePro(kind, plans ?? []);
        if (!mounted.current || result === 'cancelled') return;
        if (result === 'missing') {
          setNotice(playTest ? 'No Pro purchase found for this Google Play account.'
            : testLabel ? 'No test purchase found. Paid App Store subscriptions are separate.'
            : 'No Pro purchase found for this store account.');
          return;
        }
        setVerifying(true);
      }
      const next = await questionAllowance();
      if (!mounted.current) return;
      if ((kind !== 'refresh' || verifying) && !next.pro) setNotice('Waiting for Pro to activate. Check again in a moment.');
      refresh(next);
    } catch {
      if (mounted.current) setNotice('Could not check your plan. Please try again.');
    } finally {
      running.current = false;
      if (mounted.current) { setBusy(false); onBusyChange?.(false); }
    }
  }

  const restore = <Pressable accessibilityRole="button" disabled={busy} style={touch} onPress={() => void perform('restore')}>
    <Text style={small}>{testLabel === 'TestFlight' ? 'Restore test purchases' : 'Restore purchases'}</Text>
  </Pressable>;
  const feedback = <>
    {!!notice && <Text accessibilityRole="alert" style={small}>{notice}</Text>}
    {busy ? <Text style={small}>Checking your plan…</Text> : (notice || status.inFlight > 0) ?
      <Pressable accessibilityRole="button" style={touch} onPress={() => void perform('refresh')}>
        <Text style={small}>Check again</Text>
      </Pressable> : null}
  </>;
  // A returning subscriber can restore without spending free questions or loading offers.
  const previewPlans = (playTest || Platform.OS === 'ios') && canBuyPro() && !status.pro && !status.inFlight && status.remaining > 0;
  if (status.remaining > 0 && !previewPlans) {
    if (status.pro || status.inFlight || !canBuyPro()) return null;
    return <View style={{ alignItems: 'flex-start' }}>
      {restore}
      {feedback}
    </View>;
  }

  return <View style={{ gap: 6 }}>
    {!previewPlans && <Text style={type({ size: 17, width: 96, lineHeight: 1.32, color: ink.near })}>
      {status.inFlight ? 'Another answer is on its way.' : status.pro
        ? 'You’ve used this month’s Pro questions.' : 'You’ve used your ' + status.limit + ' free questions.'}
    </Text>}
    {!previewPlans && !status.inFlight && <Text style={small}>{status.limit} more on {resetDate(status)}.</Text>}
    {!status.pro && !status.inFlight && canBuyPro() && <>
      <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ expanded }}
        onPress={() => expanded ? setExpanded(false) : void perform('show')}
        style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 6 }}>
        <Mark size={26} color={LIVE} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={action}>Chinotto Pro</Text>
          <Text style={small}>{status.proLimit} questions a month</Text>
        </View>
        <Text style={action}>{expanded ? '−' : '→'}</Text>
      </Pressable>
      {previewPlans && !expanded && restore}
      {expanded && <>
        {status.appleSandbox && <Text style={small}>Apple Sandbox · Test purchases are separate from paid subscriptions.</Text>}
        {playTest && <Text style={small}>Use a license tester account and a Google Play test card. Other payment methods may charge you.</Text>}
        {testLabel === 'TestFlight' && <Text style={small}>TestFlight · Test purchases only. Paid App Store subscriptions are separate.</Text>}
        {plans?.length === 0 && <Text style={small}>Plans are unavailable right now.</Text>}
        {rows.map(plan => {
          const picked = chosen === plan.id;
          const title = { yearly: 'Yearly', monthly: 'Monthly', lifetime: 'Lifetime' }[plan.id];
          const color = picked ? LIVE : ink.near;
          return <Pressable key={plan.id} disabled={busy || verifying} accessibilityRole="radio"
            accessibilityState={{checked:picked}} onPress={() => choose(plan.id)}
            style={{ borderTopWidth: .7, borderColor: rule.line, minHeight: 50, paddingVertical:6,
              alignItems: 'center', flexDirection: 'row', gap: 10 }}>
            <View style={{width:12,height:12,borderRadius:6,borderWidth:1,borderColor:color,
              alignItems:'center',justifyContent:'center'}}>
              {picked && <View style={{width:6,height:6,borderRadius:3,backgroundColor:LIVE}}/>}
            </View>
            <Text style={[action, {color}]}>{title}</Text>
            <Text style={[small,{flex:1}]}>{plan.note}</Text>
            <Text style={[action, {color}]}>{plan.price}</Text>
          </Pressable>;
        })}
        {selected && !verifying && <Pressable accessibilityRole="button" disabled={busy}
          onPress={() => void perform(selected.id)}
          style={{ minHeight: 48, borderTopWidth: .7, borderColor:rule.line, flexDirection:'row', alignItems:'center' }}>
          <Text style={[action,{flex:1}]}>Subscribe · {selected.price} {selected.name}</Text>
          <Text style={action}>→</Text>
        </Pressable>}
        {plans?.some(p => p.kind !== 'lifetime') && <Text style={small}>Subscriptions renew automatically until cancelled in {Platform.OS === 'android' ? 'Google Play' : 'the App Store'}.</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
          {restore}
          {([['Manage', MANAGE_SUBSCRIPTIONS_URL], ['Terms', TERMS_OF_USE_URL], ['Privacy', PRIVACY_POLICY_URL]] as const).map(([label, url]) =>
            <Pressable key={label} accessibilityRole="link" style={touch} onPress={() => void Linking.openURL(url).catch(() => setNotice('Could not open this link.'))}>
              <Text style={small}>{label}</Text>
            </Pressable>)}
        </View>
      </>}
    </>}
    {feedback}
  </View>;
}
