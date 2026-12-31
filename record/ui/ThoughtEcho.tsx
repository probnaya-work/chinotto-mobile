import React, { useEffect, useMemo, useState } from 'react';
import { AppState, Image, StyleSheet, useWindowDimensions, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useRecordTheme } from './appearance';
import { useReducedMotion } from './Edge';
import { requireOptionalNativeModule } from 'expo';
import type { ExpoWebGLRenderingContext } from 'expo-gl';
import { createSilkRenderer } from './silkField';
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

const GLView = requireOptionalNativeModule('ExpoGL')
  ? (require('expo-gl') as typeof import('expo-gl')).GLView : null;

function StillContour({ text, light }: { text: string; light: boolean }) {
  const paths = useMemo(() => contourLayers(text).flat(), [text]);
  return <Svg width="100%" height="100%" viewBox="-110 -79 230 158">
    <Defs><LinearGradient id="ink" x1="5%" y1="95%" x2="90%" y2="8%">
      <Stop offset="0" stopColor={light ? '#586752' : '#64705c'} />
      <Stop offset=".23" stopColor={light ? '#374d35' : '#d1edac'} />
      <Stop offset=".72" stopColor={light ? '#74806b' : '#6f8266'} />
      <Stop offset="1" stopColor={light ? '#475c41' : '#cedab5'} />
    </LinearGradient></Defs>
    {paths.map((d, i) => <Path key={i} d={d} fill="none" stroke="url(#ink)" strokeWidth={.67} />)}
  </Svg>;
}

// Use this pair wherever there is no individual thought to draw.
// The poster is the zero-time frame of this exact sentence.
export const chinottoContour = {
  text: 'Some thoughts take years to finish.',
  poster: require('../../assets/intro/manifesto-still.png'),
} as const;

type ContourProps = { text: string; reduced: boolean; poster?: number };

function SilkSurface({ text, reduced, poster, onReady }: ContourProps & { onReady: (value: boolean) => void }) {
  const palette = useRecordTheme();
  const [context, setContext] = useState<ExpoWebGLRenderingContext | null>(null);
  const density = useWindowDimensions().scale;
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const width = Math.round(layout.width * density), height = Math.round(layout.height * density);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!context || failed || !width || !height) return;
    let renderer: ReturnType<typeof createSilkRenderer>;
    try { renderer = createSilkRenderer(context, text, palette.SURFACE); }
    catch { setFailed(true); return; }

    let frame = 0;
    let start: number | undefined;
    let waiting = poster != null ? 6 : 0;
    const render = () => {
      const now = performance.now();
      // Hold phase zero while the native surface queues and presents its first frames.
      // Sharing has no poster and keeps both surfaces on the same clock.
      if (waiting > 0) start = now;
      try { renderer.draw(reduced ? 0 : now - (start ?? 0), width, height); }
      catch { setFailed(true); return; }
      if (waiting > 0 && --waiting === 0) onReady(true);
      if (!reduced) frame = requestAnimationFrame(render);
    };
    const update = (active: boolean) => {
      cancelAnimationFrame(frame);
      if (active) frame = requestAnimationFrame(render);
    };
    update(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    const sub = AppState.addEventListener('change', state => update(state === 'active'));
    return () => {
      if (poster != null) onReady(false);
      sub.remove();
      cancelAnimationFrame(frame);
      renderer.dispose();
    };
  }, [context, failed, text, reduced, poster, onReady, palette.SURFACE, width, height]);

  if (!GLView || failed) return poster != null ? null : <StillContour text={text} light={palette.mode === 'light'} />;
  return <GLView style={StyleSheet.absoluteFill}
    onContextCreate={setContext}
    onLayout={({ nativeEvent: { layout: next } }) => {
      setLayout(last => last.width === next.width && last.height === next.height ? last : next);
    }} />;
}

// The same text generates the same contour wherever it appears.
export function ThoughtContour(props: ContourProps) {
  const { SURFACE } = useRecordTheme();
  const [presented, setPresented] = useState(false);
  // Keep the native GL view mounted in the same hierarchy. Changing its opacity
  // can reparent the underlying surface when React Native flattens the view.

  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden pointerEvents="none" style={{ width: '100%', aspectRatio: 1.55 }}>
      {props.poster != null && props.reduced ? null : <SilkSurface {...props} onReady={setPresented} />}
      {props.poster != null && (
        <Image source={props.poster} defaultSource={props.poster} fadeDuration={0} resizeMode="contain"
          style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', backgroundColor: SURFACE, opacity: presented && !props.reduced ? 0 : 1 }]} />
      )}
    </View>
  );
}

export function ThoughtEcho({ text, recipient, sent }: { text: string; recipient?: string; sent: boolean }) {
  const palette = useRecordTheme();
  const reduced = useReducedMotion();
  const labels = recipient ? ['Your Record', 'To ' + recipient] : ['Your Record'];
  return <View style={{ flexDirection: 'row', gap: 12, marginVertical: 6 }}>
    {labels.map((label, copy) => <View key={copy} style={{ flex: 1, alignItems: 'center' }}>
      <View style={{ width: '100%', maxWidth: recipient ? 124 : 174, opacity: copy && !sent ? .24 : 1 }}>
        <ThoughtContour text={text} reduced={reduced} />
      </View>
      <Text style={{ ...type({ size: 12, width: 94, italic: true, color: palette.LIVE }), textAlign: 'center' }}>{label}</Text>
    </View>)}
  </View>;
}
