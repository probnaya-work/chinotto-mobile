import * as Haptics from 'expo-haptics';

import { setFeedbackPreferenceForTests, thoughtLanded, loadFeedbackPreference, settingsPullReady } from '../feedback';

const impact = jest.mocked(Haptics.impactAsync);
const selection = jest.mocked(Haptics.selectionAsync);

describe('what the record lets you feel', () => {
  beforeEach(() => {
    impact.mockClear();
    selection.mockClear();
    setFeedbackPreferenceForTests(null);
  });

  it('is one light impact, and only one', () => {
    thoughtLanded();
    expect(impact).toHaveBeenCalledTimes(1);
    expect(impact).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
  });

  it('says nothing when the preference says not to', () => {
    setFeedbackPreferenceForTests(false);
    thoughtLanded();
    settingsPullReady();
    expect(impact).not.toHaveBeenCalled();
    expect(selection).not.toHaveBeenCalled();
  });

  it('defaults to on, because that is what an upgrading install already has', async () => {
    await loadFeedbackPreference();
    thoughtLanded();
    expect(impact).toHaveBeenCalledTimes(1);
  });
});
