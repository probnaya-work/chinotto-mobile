import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import type { DeliveryStatus } from '../../sync/contactSharing';
import { useRecordTheme } from './appearance';

export const deliveryStatusLabel: Record<DeliveryStatus, string> = {
  received: 'Copy received in their Chinotto',
  pending: 'Sent, awaiting receipt confirmation',
  unknown: 'Sent, receipt unavailable',
  earlier: 'An earlier version was shared',
};

/** Shape carries the state as well as colour; parent controls provide the spoken label. */
export function DeliveryMark({ status, size = 16 }: { status: DeliveryStatus; size?: number }) {
  const { LIVE, ink } = useRecordTheme();
  const color = status === 'received' ? LIVE : ink.far;
  return <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24">
    {status === 'received' ? <Path d="m5 12 4 4L19 6" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      : status === 'pending' ? <>
        <Circle cx={12} cy={12} r={8} fill="none" stroke={color} strokeWidth={1.3} />
        <Path d="M12 7v5l3 2" fill="none" stroke={color} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
      </> : status === 'earlier' ? <Path d="M5 10a7 7 0 1 1 0 5M5 5v5h5" fill="none" stroke={color} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
        : <Path d="M7 12h10" stroke={color} strokeWidth={1.3} strokeLinecap="round" />}
  </Svg>;
}
