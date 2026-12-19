import React, { useEffect, useRef } from 'react';
import { Animated, Pressable } from 'react-native';

export type CompactNeighbours = {
  offset: number;
  above: { gap: number; offset: number } | null;
  below: { offset: number } | null;
};

const stationary: CompactNeighbours = { offset: 0, above: null, below: null };
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Include scroll-focus movement when finding the midpoint of the visible gap. */
export function compactSpacing(gap: number, { offset, above, below }: CompactNeighbours) {
  return {
    top: above ? (above.gap + offset - above.offset) / 2 : offset,
    bottom: below ? (gap + below.offset - offset) / 2 : gap - offset,
  };
}

export function CompactMomentTarget({ gap, neighbours = stationary, onPress, children }: {
  gap: number;
  neighbours?: CompactNeighbours;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const { top, bottom } = compactSpacing(gap, neighbours);
  const space = useRef(new Animated.ValueXY({ x: top, y: bottom })).current;
  useEffect(() => {
    const animation = Animated.spring(space, {
      toValue: { x: top, y: bottom }, damping: 24, stiffness: 190, mass: 0.65,
      overshootClamping: true, useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [space, top, bottom]);

  // Shared space is inside the button. Outer margins keep other controls
  // separate, and let the first and last words follow the existing focus motion.
  return (
    <AnimatedPressable onPress={onPress} accessibilityRole="button" style={{
      paddingTop: neighbours.above ? space.x : 0,
      paddingBottom: neighbours.below ? space.y : 0,
      marginTop: neighbours.above ? 0 : space.x,
      marginBottom: neighbours.below ? 0 : space.y,
    }}>
      {children}
    </AnimatedPressable>
  );
}
