import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { watchEntryDeliveries, type ContactDelivery } from '../../sync/contactSharing';
import { getOrInitFirestore } from '../../sync/firebaseSync';
import { useRecordTheme } from './appearance';
import { type } from './type';
import { DeliveryMark, deliveryStatusLabel } from './delivery-mark';

export function SharingStatus({ uid, thoughtId, onOpen }: { uid: string; thoughtId: string; onOpen?: () => void }) {
  const { ink } = useRecordTheme();
  const [items, setItems] = useState<ContactDelivery[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setItems([]); setFailed(false);
    return watchEntryDeliveries(getOrInitFirestore(), uid, thoughtId, values => {
      setItems(values); setFailed(false);
    }, () => setFailed(true));
  }, [uid, thoughtId]);
  const latest = [...new Map([...items].reverse().map(item => [item.recipientUid, item])).values()];
  if (!latest.length) return null;
  const state = (item: ContactDelivery) => failed ? 'unknown' as const : item.receivedAt ? 'received' as const : item.legacy ? 'unknown' as const : 'pending' as const;
  return <Pressable accessibilityRole={onOpen ? 'button' : undefined}
    accessibilityLabel={'Shared with ' + latest.map(item => item.recipientName + ', ' + deliveryStatusLabel[state(item)]).join('; ')}
    accessibilityHint={onOpen ? 'Opens sharing history' : undefined}
    onPress={event => { event.stopPropagation(); onOpen?.(); }}
    style={{ marginTop: 8, minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
    <Svg accessible={false} width={13} height={13} viewBox="0 0 16 16">
      <Path d="M3 13 13 3M5 3h8v8" fill="none" stroke={ink.meta} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
    {latest.map(item => <View key={item.recipientUid} accessible={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Text style={type({ size: 12, width: 90, color: ink.far })}>{item.recipientName}</Text>
      <DeliveryMark status={state(item)} size={14} />
    </View>)}
  </Pressable>;
}
