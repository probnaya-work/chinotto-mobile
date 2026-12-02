import { act, renderHook } from '@testing-library/react-native';
import { toMaterial } from '../__testsupport__/prototypeCorpus';
import type { TracesInput } from '../model/traces';
import { useReaderTraces } from '../useReaderTraces';

const thought = (id: string, text: string) => toMaterial({ id, text, at: 1, kind: 'text' });
const idle = { didTimeout: false, timeRemaining: () => 20 };

function controlFrames() {
  let nextId = 0;
  const frames = new Map<number, (time: number) => void>();
  const slices = new Map<number, (deadline: typeof idle) => void>();
  const idleProperty = Object.getOwnPropertyDescriptor(globalThis, 'requestIdleCallback');
  const cancelProperty = Object.getOwnPropertyDescriptor(globalThis, 'cancelIdleCallback');
  const request = jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++nextId, callback);
    return nextId;
  });
  const cancel = jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
    if (id != null) frames.delete(id);
  });
  Object.defineProperty(globalThis, 'requestIdleCallback', { configurable: true, value: (callback: (deadline: typeof idle) => void) => {
    slices.set(++nextId, callback);
    return nextId;
  } });
  Object.defineProperty(globalThis, 'cancelIdleCallback', { configurable: true, value: (id: number) => { slices.delete(id); } });
  return {
    paint() {
      const callbacks = [...frames.values()];
      frames.clear();
      act(() => callbacks.forEach((callback) => callback(0)));
    },
    nextSlice() {
      const first = slices.entries().next().value;
      if (!first) throw new Error('Expected reader work to be queued');
      const [id, callback] = first;
      slices.delete(id);
      act(() => callback(idle));
    },
    pending: () => slices.size,
    restore() {
      request.mockRestore();
      cancel.mockRestore();
      if (idleProperty) Object.defineProperty(globalThis, 'requestIdleCallback', idleProperty);
      else Reflect.deleteProperty(globalThis, 'requestIdleCallback');
      if (cancelProperty) Object.defineProperty(globalThis, 'cancelIdleCallback', cancelProperty);
      else Reflect.deleteProperty(globalThis, 'cancelIdleCallback');
    },
  };
}

it('waits for the first frame and completes evidence across bounded slices', () => {
  const clock = controlFrames();
  const related = thought('related', 'quiet attention at home');
  const request = {
    line: [thought('focus', 'quiet attention eases work')],
    material: [...Array.from({ length: 2100 }, (_, i) => thought(`other-${i}`, 'a different subject')), related],
    includeGuesses: false,
  };
  const view = renderHook(() => useReaderTraces(request));
  try {
    expect(view.result.current).toEqual([]);
    expect(clock.pending()).toBe(0);
    clock.paint();
    clock.nextSlice();
    expect(view.result.current).toEqual([]);
    expect(clock.pending()).toBe(1);
    for (let i = 0; i < 30 && clock.pending(); i += 1) clock.nextSlice();
    expect(view.result.current).toEqual([expect.objectContaining({ material: related, phrase: 'quiet attention' })]);
  } finally {
    view.unmount();
    clock.restore();
  }
});

it('cancels work on reader changes and hides completed evidence immediately on close', () => {
  const clock = controlFrames();
  const related = thought('related', 'creative practice matters');
  const request: TracesInput = { line: [thought('first', 'creative practice today')], material: [related] };
  const replacement: TracesInput = { line: [thought('second', 'another unrelated topic')], material: [related] };
  const view = renderHook(({ input }: { input: TracesInput | null }) => useReaderTraces(input),
    { initialProps: { input: request } });
  try {
    clock.paint();
    expect(clock.pending()).toBe(1);
    view.rerender({ input: replacement });
    expect(clock.pending()).toBe(0);
    clock.paint();
    clock.nextSlice();
    expect(view.result.current).toEqual([]);
    view.rerender({ input: request });
    clock.paint();
    clock.nextSlice();
    expect(view.result.current[0]?.material).toBe(related);
    view.rerender({ input: null });
    expect(view.result.current).toEqual([]);
    expect(clock.pending()).toBe(0);
  } finally {
    view.unmount();
    clock.restore();
  }
});
