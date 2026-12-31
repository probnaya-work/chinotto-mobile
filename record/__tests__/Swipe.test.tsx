import { act, renderHook } from '@testing-library/react-native';
import { PanResponder, type GestureResponderEvent, type PanResponderGestureState,
  type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { shouldDismiss, useSwipe } from '../ui/Swipe';

jest.mock('../ui/Edge', () => ({ useReducedMotion: () => true }));

function gesture(axis: 'back' | 'down') {
  const close = jest.fn();
  const create = jest.spyOn(PanResponder, 'create');
  const hook = renderHook((disabled: boolean) => useSwipe(axis, close, disabled), { initialProps: false });
  const callbacks = create.mock.calls[0][0];
  create.mockRestore();
  const event = (pageX: number) => ({ nativeEvent: { pageX, touches: [{}] } } as unknown as GestureResponderEvent);
  const move = (dx: number, dy: number) => ({ dx, dy, vx: 0, vy: 0, numberActiveTouches: 1 } as PanResponderGestureState);
  return {
    close, hook,
    start: (x: number) => callbacks.onStartShouldSetPanResponderCapture!(event(x), move(0, 0)),
    move: (x: number, y: number) => callbacks.onMoveShouldSetPanResponderCapture!(event(x), move(x, y)),
    end: (x: number, y: number) => act(() => callbacks.onPanResponderRelease!(event(x), move(x, y))),
    scroll: (y: number) => hook.result.current.scrollProps.onScroll({
      nativeEvent: { contentOffset: { y } },
    } as NativeSyntheticEvent<NativeScrollEvent>),
  };
}

it('leaves taps, mid-page swipes and vertical scrolls to the content', () => {
  const g = gesture('back');
  expect(g.start(50)).toBe(false);
  expect(g.move(150, 0)).toBe(false);
  g.start(10);
  expect(g.move(4, 15)).toBe(false);
  expect(g.move(150, 15)).toBe(false);
  g.start(10);
  expect(g.move(2, 1)).toBe(false);
  expect(g.move(35, 4)).toBe(true);
  g.end(140, 10);
  expect(g.close).toHaveBeenCalledTimes(1);
});

it('lets the body scroll to the top without closing, and permits a fresh pull', () => {
  const g = gesture('down');
  g.scroll(42);
  g.start(100);
  g.hook.result.current.scrollProps.onTouchStart();
  g.scroll(0);
  expect(g.move(1, 150)).toBe(false);
  g.start(100);
  g.hook.result.current.scrollProps.onTouchStart();
  expect(g.move(1, 150)).toBe(true);
  g.end(1, 150);
  expect(g.close).toHaveBeenCalledTimes(1);
});

it('protects the date picker, a busy sheet and a draft created during the drag', () => {
  const g = gesture('down');
  g.start(100);
  g.hook.result.current.blockScroll();
  expect(g.move(3, 150)).toBe(false);
  g.start(100);
  expect(g.move(3, 150)).toBe(true);
  g.hook.rerender(true);
  g.end(3, 150);
  expect(g.close).not.toHaveBeenCalled();
  g.start(100);
  expect(g.move(0, 150)).toBe(false);
});

it('accepts a flick but ignores a short drag or a reversal', () => {
  expect(shouldDismiss(44, .7, 400)).toBe(true);
  expect(shouldDismiss(44, .1, 400)).toBe(false);
  expect(shouldDismiss(200, -.6, 400)).toBe(false);
});
