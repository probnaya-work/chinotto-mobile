import { useEffect, useState } from 'react';
import { scanTraces, type Trace, type TracesInput } from './model/traces';

const SLICE_MS = 4;
const MAX_STEPS = 1024;
const IDLE_TIMEOUT_MS = 200;
const NO_TRACES: Trace[] = [];

/** Compute reader evidence after the opening render. Each request owns its callbacks. */
export function useReaderTraces(request: TracesInput | null): Trace[] {
  const [finished, setFinished] = useState<{ request: TracesInput; traces: Trace[] } | null>(null);

  useEffect(() => {
    setFinished(null);
    if (!request) return;
    const input = request;
    const scan = scanTraces(input);
    let active = true;
    let cancelSlice: (() => void) | undefined;

    function scheduleSlice() {
      if (typeof requestIdleCallback === 'function' && typeof cancelIdleCallback === 'function') {
        const handle = requestIdleCallback((deadline) => {
          runSlice(() => deadline.didTimeout || deadline.timeRemaining() > 0);
        }, { timeout: IDLE_TIMEOUT_MS });
        cancelSlice = () => cancelIdleCallback(handle);
      } else {
        const handle = setTimeout(() => runSlice(() => true), 16);
        cancelSlice = () => clearTimeout(handle);
      }
    }

    function runSlice(hasTime: () => boolean) {
      if (!active) return;
      const end = performance.now() + SLICE_MS;
      for (let i = 0; i < MAX_STEPS && hasTime() && performance.now() < end; i += 1) {
        const step = scan.next();
        if (step.done) {
          setFinished({ request: input, traces: step.value });
          return;
        }
      }
      scheduleSlice();
    }

    const frame = requestAnimationFrame(scheduleSlice);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      cancelSlice?.();
    };
  }, [request]);

  return finished && finished.request === request ? finished.traces : NO_TRACES;
}
