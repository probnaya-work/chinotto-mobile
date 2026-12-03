import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { getHapticsEnabled } from '../storage/settingsPrefs';

/** Read once and cached, so landing a thought never waits on storage. */
let enabled: boolean | null = null;

export async function loadFeedbackPreference(): Promise<void> {
  enabled = await getHapticsEnabled();
}

function feedbackAllowed(): boolean {
  return enabled !== false && Platform.OS !== 'web';
}

/** Confirm that the thought has been persisted. */
export function thoughtLanded(): void {
  if (!feedbackAllowed()) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Signal that releasing the pull will open Settings. */
export function settingsPullReady(): void {
  if (!feedbackAllowed()) return;
  void Haptics.selectionAsync().catch(() => {});
}

/** Tests only. */
export function setFeedbackPreferenceForTests(value: boolean | null): void {
  enabled = value;
}
