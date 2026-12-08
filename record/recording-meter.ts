export const WAVEFORM_BARS = 9;
export const QUIET_WAVEFORM: readonly number[] = Array<number>(WAVEFORM_BARS).fill(0);

export function createRecordingMeter() {
  let samples = QUIET_WAVEFORM;
  const listeners = new Set<(samples: readonly number[]) => void>();
  const publish = () => listeners.forEach((listener) => listener(samples));

  return {
    sample(level: number) {
      samples = [...samples.slice(1), Math.sqrt(Math.min(1, Math.max(0, level)))];
      publish();
    },
    reset() {
      samples = QUIET_WAVEFORM;
      publish();
    },
    subscribe(listener: (samples: readonly number[]) => void) {
      listeners.add(listener);
      listener(samples);
      return () => { listeners.delete(listener); };
    },
  };
}

export type RecordingMeter = ReturnType<typeof createRecordingMeter>;
