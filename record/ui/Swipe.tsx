import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, useWindowDimensions, type NativeScrollEvent,
  type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { useReducedMotion } from './Edge';

type Axis = 'back' | 'down';

// A slow deliberate pull or a shorter flick. Reversing towards the starting
// edge cancels the gesture, even after crossing the distance threshold.
export function shouldDismiss(distance: number, velocity: number, extent: number) {
  return velocity > -0.3 && (distance >= Math.min(108, extent * .28)
    || (distance >= 32 && velocity >= .55));
}

export function useSwipe(axis: Axis, onDismiss: () => void, disabled = false) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const offset = useRef(new Animated.Value(0)).current;
  const scrollY = useRef(0);
  const current = useRef({ onDismiss, disabled, reduced, width, height });
  current.current = { onDismiss, disabled, reduced, width, height };
  const drag = useMemo(() => {
    const sheet = axis === 'down';
    let possible = false;
    let closing = false;
    const reset = () => {
      closing = false;
      offset.setValue(0);
    };
    const cancel = () => {
      if (current.current.reduced) reset();
      else Animated.spring(offset, { toValue: 0, speed: 24, bounciness: 0, useNativeDriver: true }).start();
    };
    const handlers = PanResponder.create({
      onStartShouldSetPanResponderCapture(event) {
        const { pageX, touches } = event.nativeEvent;
        possible = !closing && !current.current.disabled && touches.length === 1 && (sheet || pageX <= 28);
        return false;
      },
      onMoveShouldSetPanResponderCapture(_, { dx, dy, numberActiveTouches }) {
        if (!possible || current.current.disabled || numberActiveTouches !== 1) return false;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 5) return false;
        // Once a scroll starts, turning the finger must not dismiss the view.
        possible = sheet ? dy > Math.abs(dx) * 1.4 : dx > Math.abs(dy) * 1.4;
        return possible;
      },
      onPanResponderGrant: () => offset.stopAnimation(),
      onPanResponderMove(_, { dx, dy, numberActiveTouches }) {
        if (numberActiveTouches !== 1) possible = false;
        if (!possible || current.current.reduced) return;
        offset.setValue(Math.max(0, sheet ? dy : dx));
      },
      onPanResponderRelease(_, { dx, dy, vx, vy }) {
        const { disabled, reduced, width, height, onDismiss } = current.current;
        const extent = sheet ? height : width;
        if (!possible || disabled || !shouldDismiss(sheet ? dy : dx, sheet ? vy : vx, extent)) {
          cancel();
          return;
        }
        if (reduced) { reset(); onDismiss(); return; }
        closing = true;
        Animated.timing(offset, { toValue: extent, duration: 155, useNativeDriver: true }).start(({ finished }) => {
          if (finished && !current.current.disabled) current.current.onDismiss();
          reset();
        });
      },
      onPanResponderTerminate: cancel,
    }).panHandlers;
    return {
      handlers,
      blockScroll: () => { possible = false; },
      // Only a drag that *started* at the top may take over from scrolling.
      // Dragging the header always works, including with a scrolled body.
      scrollProps: {
        onTouchStart: () => { if (scrollY.current > 1) possible = false; },
        onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { scrollY.current = e.nativeEvent.contentOffset.y; },
        scrollEventThrottle: 16,
      },
    };
  }, [axis, offset]);
  useEffect(() => () => offset.stopAnimation(), [offset]);
  return { ...drag, offset };
}

export function SwipeBack({ back, disabled, style, ...props }: ViewProps & {
  back: () => void; disabled?: boolean;
}) {
  const swipe = useSwipe('back', back, disabled);
  return <Animated.View {...props} {...swipe.handlers} style={[style, { transform: [{ translateX: swipe.offset }] }]} />;
}
