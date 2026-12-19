import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useRecordTheme } from './appearance';
import { useReducedMotion } from './Edge';
import { type } from './type';

/** The approved contour uses the first five word lengths and the average across the full thought. */
export function contourLayers(text: string) {
  const lengths = (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(word => word.length);
  const mean = lengths.reduce((a, b) => a + b, 0) / Math.max(1, lengths.length);
  const amplitude = 10 + Math.min(mean, 10) * 1.8;
  const phase = lengths.slice(0, 5).reduce((sum, length, i) => sum + length * (i + 1), 0) * .05;
  // Group adjacent strands so the renderer moves only seven native layers per copy.
  return Array.from({ length: 7 }, (_, layer) => {
    const paths = [];
    for (let i = Math.floor(layer * 57 / 7); i < Math.floor((layer + 1) * 57 / 7); i++) {
      const u = i / 56;
      const points = [];
      for (let k = 0; k <= 128; k++) {
        const a = k * Math.PI / 64;
        const twist = a + .6 * u + .18 * Math.sin(a + phase);
        const r = 46 + 26 * u + amplitude * Math.sin(2 * a + phase + u * 3.1) + 5 * Math.sin(3 * a + u * 4);
        const x = r * Math.cos(twist), y = r * Math.sin(twist);
        points.push((k ? 'L' : 'M') + (x * 1.14 + y * .45 + 15 * Math.sin(u * Math.PI)).toFixed(2)
          + ' ' + (y * .66 - x * .29 + 14 * (u - .5)).toFixed(2));
      }
      paths.push(points.join(' ') + 'Z');
    }
    return paths;
  });
}

export function ThoughtEcho({ text, recipient, sent }: { text: string; recipient?: string; sent: boolean }) {
  const palette = useRecordTheme();
  const reduced = useReducedMotion();
  const phase = useRef(new Animated.Value(0)).current;
  const layers = useMemo(() => contourLayers(text), [text]);
  useEffect(() => {
    phase.setValue(0);
    if (reduced) return;
    const half = (toValue: number) => Animated.timing(phase, {
      toValue, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false,
    });
    const loop = Animated.loop(Animated.sequence([half(1), half(0)]));
    loop.start();
    return () => loop.stop();
  }, [phase, reduced]);
  const transforms = useMemo(() => layers.map((_, i) => {
    const span = Math.sin(i * Math.PI / (layers.length - 1));
    return { transform: [
      { translateX: phase.interpolate({ inputRange: [0, 1], outputRange: [-1.6 * span, 1.6 * span] }) },
      { rotate: phase.interpolate({ inputRange: [0, 1], outputRange: [(-2.2 * span) + 'deg', (2.2 * span) + 'deg'] }) },
    ] };
  }), [phase, layers]);
  const light = palette.mode === 'light';
  const labels = recipient ? ['Your Record', 'To ' + recipient] : ['Your Record'];
  return <View style={{ flexDirection: 'row', gap: 12, marginVertical: 6 }}>
    {labels.map((label, copy) => <View key={copy} style={{ flex: 1, alignItems: 'center' }}>
      <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
        style={{ width: '100%', maxWidth: recipient ? 124 : 174, aspectRatio: 1.55, opacity: copy && !sent ? .24 : 1 }}>
        {layers.map((paths, i) => <Animated.View key={i} style={[StyleSheet.absoluteFill, transforms[i]]}>
          <Svg width="100%" height="100%" viewBox="-110 -79 230 158">
            <Defs><LinearGradient id="ink" x1="5%" y1="95%" x2="90%" y2="8%">
              <Stop offset="0" stopColor={light ? '#586752' : '#64705c'} />
              <Stop offset=".23" stopColor={light ? '#374d35' : '#d1edac'} />
              <Stop offset=".72" stopColor={light ? '#74806b' : '#6f8266'} />
              <Stop offset="1" stopColor={light ? '#475c41' : '#cedab5'} />
            </LinearGradient></Defs>
            {paths.map((d, j) => <Path key={j} d={d} fill="none" stroke="url(#ink)" strokeWidth={.67} />)}
          </Svg>
        </Animated.View>)}
      </View>
      <Text style={{ ...type({ size: 12, width: 94, italic: true, color: palette.LIVE }), textAlign: 'center' }}>{label}</Text>
    </View>)}
  </View>;
}
