import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useRecordTheme } from './appearance';
import { contourLayers } from './ThoughtEcho';

/** The artwork takes only spare list space and is independent of the address book. */
export function ContactsEcho() {
  const contour = useMemo(() => contourLayers('Chinotto').map(layer => layer.join(' ')), []);
  const { LIVE } = useRecordTheme();
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    pointerEvents="none" style={{ flexGrow: 1 }}>
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }]}>
      <Svg width="64%" height="68%" style={{ maxHeight: 170, maxWidth: 230 }} viewBox="-110 -79 230 158">
        {contour.map((d, i) => <Path key={i} d={d} fill="none" stroke={LIVE} strokeOpacity={0.45} strokeWidth={0.7} />)}
      </Svg>
    </View>
  </View>;
}
