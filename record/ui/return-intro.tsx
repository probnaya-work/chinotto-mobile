import React, { useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type LayoutRectangle,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, initialWindowMetrics } from 'react-native-safe-area-context';

import { parts } from '../model/words';
import { useRecordAppearance } from './appearance';
import { useReducedMotion } from './Edge';
import { Mark } from './Mark';
import { Marked } from './Marked';
import { motion } from './tokens';
import { type } from './type';

const PHRASE = 'leave a little room';
const EARLIER = 'A morning without screens. I want to';
const END = 'before the day begins.';
const TODAY = 'Before I open the inbox, I want to';
const TODAY_SIZE = 23;
const TRACKING = -0.052;
const SOURCE_PARTS = parts(`${EARLIER}\n${PHRASE} ${END}`, [PHRASE]);

type Flight = { from: LayoutRectangle; to: LayoutRectangle };

export function ReturnIntro({ onClose }: { onClose: () => void }) {
  const { palette: { mode, SURFACE, SURFACE_OUTER, LIVE, agency, evidence, ink, rule }, contrast } = useRecordAppearance();
  const { width, height, fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [today, setToday] = useState(false);
  const [flight, setFlight] = useState<Flight | null>(null);
  const archivePhrase = useRef<LayoutRectangle | null>(null);
  const todayPhrase = useRef<LayoutRectangle | null>(null);
  const todayRowY = useRef(0);
  const carry = useRef(new Animated.Value(0)).current;
  const reveal = useRef(new Animated.Value(1)).current;
  const compact = height < 700;
  const archiveSize = width < 360 ? 26 : 30;
  const archiveType = type({ size: archiveSize, width: 100, lineHeight: 1.15, tracking: TRACKING, color: evidence.ink });
  const todayType = type({ size: TODAY_SIZE, width: 100, lineHeight: 1.2, tracking: TRACKING, color: agency.ink });
  const contextType = type({ size: 17, width: 100, lineHeight: 1.37, color: ink.dim });
  const metaColor = contrast ? ink.meta : mode === 'dark' ? ink.dim : ink.far;
  const metaType = type({ size: 12, width: 100, color: metaColor });

  const advance = () => {
    if (today) {
      onClose();
      return;
    }

    const from = archivePhrase.current;
    const to = todayPhrase.current;
    if (!reducedMotion && fontScale <= 1.2 && from?.width && to?.width && from.height && to.height) {
      carry.setValue(0);
      reveal.setValue(0);
      setFlight({ from, to: { ...to, y: to.y + todayRowY.current } });
    }
    setToday(true);
  };

  useEffect(() => {
    if (!flight) return;
    if (reducedMotion) {
      setFlight(null);
      reveal.setValue(1);
      return;
    }
    const moving = Animated.timing(carry, {
      toValue: 1, duration: 540, easing: Easing.bezier(0.27, 0.78, 0.26, 1), useNativeDriver: true,
    });
    const returning = Animated.timing(reveal, {
      toValue: 1, delay: 480, duration: 350, easing: Easing.bezier(...motion.bezier), useNativeDriver: true,
    });
    const transition = Animated.parallel([moving, returning]);
    transition.start(({ finished }) => { if (finished) setFlight(null); });
    return () => transition.stop();
  }, [carry, flight, reducedMotion, reveal]);

  const timelinePoint = (active: boolean) => ({
    width: 5, height: 5, borderWidth: 1, borderColor: active ? agency.ink : ink.meta,
    backgroundColor: active ? agency.ink : SURFACE,
  });
  const interpolate = (from: number, to: number) => carry.interpolate({
    inputRange: [0, 1], outputRange: [from, to],
  });
  const landed = carry.interpolate({ inputRange: [0, 0.97, 1], outputRange: [0, 0, 1] });
  const paperPosition = flight ? carry : today ? 1 : 0;
  const glowCore = `${LIVE}${mode === 'dark' ? '39' : '22'}`;
  const glowEdge = `${LIVE}${mode === 'dark' ? '17' : '10'}`;
  const glow = (position: string) =>
    `radial-gradient(ellipse at ${position}, ${glowCore} 0%, ${glowEdge} 32%, transparent 72%)`;

  return (
    <SafeAreaProvider
      initialMetrics={initialWindowMetrics}
      style={[StyleSheet.absoluteFill, { backgroundColor: SURFACE }]}
    >
      <View
        aria-hidden
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, {
          opacity: contrast ? 0.25 : 1,
          experimental_backgroundImage: `linear-gradient(154deg, ${SURFACE} 0%, ${SURFACE} 55%, ${SURFACE_OUTER} 100%)`,
        }]}
      >
        <Animated.View style={[StyleSheet.absoluteFill, {
          experimental_backgroundImage: glow('12% 31%'),
          opacity: flight ? Animated.subtract(1, carry) : today ? 0 : 1,
        }]} />
        <Animated.View style={[StyleSheet.absoluteFill, {
          experimental_backgroundImage: glow('82% 35%'),
          opacity: paperPosition,
        }]} />
        <Image
          source={require('../../assets/intro/return-paper-grain.png')}
          resizeMode="repeat"
          style={{ width: '100%', height: '100%', tintColor: ink.ink, opacity: 0.24 }}
        />
      </View>
      <SafeAreaView style={{ flex: 1 }} accessibilityViewIsModal>
        <View style={{ flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 24 }}>
          <View style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View accessible accessibilityLabel="Chinotto" style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Mark size={17} rung="mid" color={ink.dim} />
              <Text style={type({ size: 16, width: 96, weight: 500, tracking: -0.025, color: ink.ink })}>chinotto</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Skip introduction"
              style={{ minHeight: 44, minWidth: 48, alignItems: 'flex-end', justifyContent: 'center' }}
            >
              <Text style={type({ size: 14, width: 94, weight: agency.weight, color: ink.dim })}>skip</Text>
            </Pressable>
          </View>

          <ScrollView
            contentInsetAdjustmentBehavior="never"
            contentContainerStyle={{ flexGrow: 1, paddingTop: compact ? 15 : 36 }}
          >
            <View
              accessible
              accessibilityLabel={today ? 'Today' : '18 November'}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 18 }}
            >
              <Text style={[metaType, { color: today ? metaColor : agency.ink }]}>18 nov</Text>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                <View style={timelinePoint(!today)} />
                <View style={{ flex: 1, height: 1, backgroundColor: rule.line }} />
                <View style={timelinePoint(today)} />
              </View>
              <Text style={[metaType, { color: today ? agency.ink : metaColor }]}>today</Text>
            </View>

            <View style={{ marginTop: compact ? 28 : 42 }}>
              <View
                accessible={!today}
                accessibilityLabel={`${EARLIER} ${PHRASE} ${END}`}
                aria-hidden={today}
                pointerEvents="none"
                style={[today && StyleSheet.absoluteFill, { paddingTop: compact ? 8 : 16, opacity: today ? 0 : 1 }]}
              >
                <Text style={contextType}>{'A morning without screens.\nI want to'}</Text>
                <Text
                  onLayout={({ nativeEvent }) => { archivePhrase.current = nativeEvent.layout; }}
                  style={[archiveType, { alignSelf: 'flex-start', marginTop: 8, marginBottom: 8 }]}
                >{PHRASE}</Text>
                <Text style={contextType}>{END}</Text>
              </View>
              <View
                accessible={today}
                accessibilityLabel={`${TODAY} ${PHRASE}.`}
                aria-hidden={!today}
                pointerEvents="none"
                style={[!today && StyleSheet.absoluteFill, { opacity: today ? 1 : 0 }]}
              >
                <Text style={[todayType, { letterSpacing: TODAY_SIZE * -0.026 }]}>{TODAY}</Text>
                <Animated.View
                  onLayout={({ nativeEvent }) => { todayRowY.current = nativeEvent.layout.y; }}
                  style={{ flexDirection: 'row', alignItems: 'baseline', opacity: flight ? landed : 1 }}
                >
                  <Text
                    onLayout={({ nativeEvent }) => {
                      const { x, y, width, height } = nativeEvent.layout;
                      todayPhrase.current = { x: x + 2, y, width: width - 4, height };
                    }}
                    style={[todayType, {
                      flexShrink: 1, paddingHorizontal: 2, color: evidence.ink,
                      backgroundColor: evidence.ground,
                    }]}
                  >{PHRASE}</Text>
                  <Text style={todayType}>.</Text>
                </Animated.View>
              </View>
              {flight ? (
                <Animated.Text
                  aria-hidden
                  pointerEvents="none"
                  style={[archiveType, {
                    position: 'absolute', top: flight.from.y, left: flight.from.x,
                    transformOrigin: 'top left',
                    opacity: Animated.subtract(1, landed),
                    transform: [
                      { translateX: interpolate(0, flight.to.x - flight.from.x) },
                      { translateY: interpolate(0, flight.to.y - flight.from.y) },
                      { scaleX: interpolate(1, flight.to.width / flight.from.width) },
                      { scaleY: interpolate(1, flight.to.height / flight.from.height) },
                    ],
                  }]}
                >{PHRASE}</Animated.Text>
              ) : null}
            </View>

            <View style={{ flexGrow: 1, minHeight: compact ? 28 : 48 }} />
            {today ? (
              <Animated.View style={{
                borderLeftWidth: 1, borderLeftColor: evidence.rail, paddingLeft: 15,
                paddingVertical: 8, marginBottom: 23, opacity: reveal,
                transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
              }}>
                <View aria-hidden style={{ position: 'absolute', top: 12, left: -3, ...timelinePoint(true) }} />
                <Text style={[metaType, { color: ink.ink, marginBottom: 5 }]}>
                  back from 18 nov <Text style={metaType}>· same words</Text>
                </Text>
                <Marked
                  parts={SOURCE_PARTS}
                  style={type({ size: 15, width: 100, lineHeight: 1.45, color: ink.dim })}
                />
              </Animated.View>
            ) : (
              <Text style={[metaType, { marginBottom: 16 }]}>An example from the Record.</Text>
            )}
          </ScrollView>

          <View style={{ borderTopWidth: 1, borderTopColor: rule.line, paddingTop: 9, paddingBottom: 5 }}>
            <Pressable
              onPress={advance}
              accessibilityRole="button"
              accessibilityLabel={today ? 'open my Record' : 'come forward to today'}
              style={({ pressed }) => ({
                minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                paddingHorizontal: today ? 12 : 0, backgroundColor: today ? agency.ink : 'transparent',
                opacity: pressed ? 0.76 : 1,
              })}
            >
              <Text style={[type({ size: 14, width: 94, weight: agency.weight, color: today ? agency.ground : agency.ink }),
                { flexShrink: 1 }]}>
                {today ? 'open my Record' : 'come forward to today'}
              </Text>
              <Text aria-hidden style={{ fontSize: 20, color: today ? agency.ground : agency.ink }}>→</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
