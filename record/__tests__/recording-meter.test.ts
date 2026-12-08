import { createRecordingMeter, QUIET_WAVEFORM, WAVEFORM_BARS } from '../recording-meter';

it('draws successive input samples and clears them for the next recording', () => {
  const meter = createRecordingMeter();
  const draw = jest.fn();
  const unsubscribe = meter.subscribe(draw);
  expect(draw).toHaveBeenLastCalledWith(QUIET_WAVEFORM);

  meter.sample(0.25);
  meter.sample(1);
  meter.sample(0);
  const samples = draw.mock.lastCall?.[0];
  expect(samples).toHaveLength(WAVEFORM_BARS);
  expect(samples.slice(-3)).toEqual([0.5, 1, 0]);

  meter.reset();
  expect(draw).toHaveBeenLastCalledWith(QUIET_WAVEFORM);
  unsubscribe();
  meter.sample(0.25);
  expect(draw).toHaveBeenCalledTimes(5);
});
