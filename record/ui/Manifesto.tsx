import React, { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { useRecordTheme } from './appearance';
import { useReducedMotion } from './Edge';
import { chinottoContour, ThoughtContour } from './ThoughtEcho';
import { type } from './type';

// Keep the first frame ready while Settings is open. The hidden page must
// neither intercept touches nor appear in the screen reader's navigation.
export function Manifesto({ active }: { active: boolean }) {
  const page = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (!active) page.current?.scrollTo({ y: 0, animated: false });
  }, [active]);
  const { ink, focused } = useRecordTheme();
  const reduced = useReducedMotion();
  const { width, fontScale } = useWindowDimensions();
  // Keep the longest phrases together in the 24 pt gutters on narrower phones.
  // With larger type, let the sentences wrap naturally.
  const body = type({
    size: width < 388 && fontScale <= 1 ? 15.25 : 16,
    width: width < 400 && fontScale <= 1 ? 90 : 94,
    lineHeight: 1.4,
    color: ink.near,
  });
  const quiet = { ...body, color: ink.far };

  return (
    <ScrollView
      ref={page}
      pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, { top: 10, opacity: active ? 1 : 0 }]}
      contentContainerStyle={{
        flexGrow: 1, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 42,
        maxWidth: 480, width: '100%', alignSelf: 'center',
      }}
      showsVerticalScrollIndicator={false}
    >
      <Text accessibilityRole="header"
        style={type({ size: 23, width: 100, lineHeight: 1.22, tracking: -0.02, color: ink.ink })}>
        thoughts take time.
      </Text>

      <View style={{ gap: 15, marginTop: 28 }}>
        <Text style={[body, { maxWidth: 284 }]}>Some thoughts arrive before we know what to do with them.</Text>
        <Text style={quiet}>
          A sentence on a walk. Something someone said. An{'\u00a0'}idea that makes no sense until three months later.
        </Text>
        <Text style={body}>Chinotto gives these thoughts a place to stay.</Text>
        <Text style={quiet}>
          You can write without organizing.{'\n'}
          Speak without preparing.{'\n'}
          Leave a thought unfinished.
        </Text>
        <Text style={body}>Time becomes part of what you write.</Text>
        <Text style={quiet}>
          When you return, you bring something new with you.{'\n'}
          Sometimes a question.{'\n'}
          Sometimes another person’s perspective.{'\n'}
          Sometimes just the distance you needed.
        </Text>
        <Text style={body}>Your Record grows with you.</Text>
      </View>

      <View style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 20, gap: 12 }}>
        <View style={{ width: '100%', maxWidth: 212 }}>
          <ThoughtContour {...chinottoContour} reduced={!active || reduced} />
        </View>
        <Text style={[type({ size: 17, width: 96, lineHeight: 1.35, color: focused[0] }), { textAlign: 'center' }]}>
          {chinottoContour.text}
        </Text>
      </View>
    </ScrollView>
  );
}
