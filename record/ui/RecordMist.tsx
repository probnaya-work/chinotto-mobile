import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, StyleSheet, View, useWindowDimensions, type ViewProps } from 'react-native';
import NativeMaskedView from '@react-native-masked-view/masked-view';
import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

import { useRecordAppearance } from './appearance';

// The package still declares the pre-React 19 NativeMethods mixin.
const MaskedView = NativeMaskedView as unknown as React.ComponentType<
  ViewProps & { maskElement: React.ReactElement }
>;

const android = Platform.OS === 'android' && Number(Platform.Version) >= 31;
const Target = android ? BlurTargetView : View;

// Keep the transition in points so a multiline draft doesn't stretch the fade.
// Both the blur and its tint follow the same soft edge.
const feather = 68;
export function captureStops(height: number) {
  const end = (feather + Math.min(60, height)) / (feather + height);
  return [0, end / 6, end / 3, end / 2, end * 2 / 3, end * 5 / 6, end] as const;
}

function useReducedTransparency() {
  const [reduced, setReduced] = useState(Platform.OS === 'ios');
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let live = true;
    const update = (value: boolean) => { if (live) setReduced(value); };
    void AccessibilityInfo.isReduceTransparencyEnabled?.().then(update, () => update(true));
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', update);
    return () => { live = false; subscription.remove(); };
  }, []);
  return reduced;
}

// One stationary gradient over the top of the viewport. The list passes
// underneath, so depth follows position without updates on every scroll frame.
export function RecordMist({ clear, children, scroll, remaining, captureHeight = 0 }: {
  clear: boolean;
  children: React.ReactNode;
  scroll: Animated.Value;
  remaining: number;
  captureHeight?: number;
}) {
  const { choice, contrast, palette } = useRecordAppearance();
  const { fontScale } = useWindowDimensions();
  const reduced = useReducedTransparency();
  const target = useRef<React.ComponentRef<typeof View>>(null);
  // Let the oldest lines come into focus even though they cannot scroll any farther.
  const opacity = useMemo(() => scroll.interpolate({
    inputRange: [remaining - 120, remaining], outputRange: [1, 0], extrapolate: 'clamp',
  }), [scroll, remaining]);
  // At rest the last line is fully sharp, even just above the field.
  const captureOpacity = useMemo(() => scroll.interpolate({
    inputRange: [0, 10, 30, 48], outputRange: [0, 0.12, 0.78, 1], extrapolate: 'clamp',
  }), [scroll]);
  const glass = (Platform.OS === 'ios' || android) && !contrast && !reduced && fontScale <= 1;
  const visible = glass && remaining > 0 && !clear;
  const surface = palette.SURFACE;
  return (
    <>
      <Target ref={target} style={{ flex: 1 }}>{children}</Target>
      {visible && (
        <Animated.View
          testID="record-mist"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.top, { opacity }]}
        >
          <MaskedView
            style={StyleSheet.absoluteFill}
            maskElement={
              <LinearGradient
                style={StyleSheet.absoluteFill}
                colors={['rgba(0,0,0,0.87)', 'rgba(0,0,0,0.46)', 'transparent']}
                locations={[0, 0.39, 1]}
              />
            }
          >
            <BlurView
              style={StyleSheet.absoluteFill}
              tint={choice}
              intensity={android ? 10 : 7}
              blurTarget={android ? target : undefined}
              blurMethod="dimezisBlurViewSdk31Plus"
            />
          </MaskedView>
        </Animated.View>
      )}
      {captureHeight > 0 && (
        <View
          testID="capture-backdrop"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.capture, { height: captureHeight, backgroundColor: glass ? 'transparent' : surface }]}
        >
          {glass && (
            <Animated.View style={[styles.feather, { opacity: captureOpacity }]}>
              <MaskedView
                style={StyleSheet.absoluteFill}
                maskElement={
                  <LinearGradient
                    style={StyleSheet.absoluteFill}
                    colors={['#00000000', '#0000000e', '#0000003a', '#00000080',
                      '#000000c5', '#000000f1', '#000000ff']}
                    locations={captureStops(captureHeight)}
                  />
                }
              >
                <BlurView
                  style={StyleSheet.absoluteFill}
                  tint={choice}
                  intensity={android ? 46 : 39}
                  blurTarget={android ? target : undefined}
                  blurMethod="dimezisBlurViewSdk31Plus"
                />
                <LinearGradient
                  style={StyleSheet.absoluteFill}
                  colors={[`${surface}48`, `${surface}78`, `${surface}ac`, `${surface}da`]}
                  locations={[0, 0.38, 0.75, 1]}
                />
              </MaskedView>
            </Animated.View>
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, height: '30%', maxHeight: 230 },
  feather: { position: 'absolute', top: -feather, left: 0, right: 0, bottom: 0 },
  capture: { position: 'absolute', bottom: 0, left: 0, right: 0 },
});
