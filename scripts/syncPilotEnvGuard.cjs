'use strict';

const googleConfigKeys = [
  'EXPO_PUBLIC_FIREBASE_API_KEY',
  'EXPO_PUBLIC_FIREBASE_APP_ID',
  'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
];

/** @param {NodeJS.ProcessEnv} [env] */
function assertGoogleSyncBuildEnv(env = process.env) {
  const pilotProject = env.CHINOTTO_SYNC_PILOT_PROJECT_ID?.trim();
  const liveProject = env.CHINOTTO_GOOGLE_SYNC_PROJECT_ID?.trim();
  const project = pilotProject || liveProject;
  if (!project) return;

  const label = pilotProject ? 'Chinotto Sync Pilot' : 'Chinotto Google Sync';
  if (pilotProject && (liveProject || pilotProject === 'chinotto')) {
    throw new Error(`[${label}] Select the Firebase configuration for the isolated pilot project.`);
  }
  if (env.EXPO_PUBLIC_FIREBASE_PROJECT_ID?.trim() !== project) {
    const expected = pilotProject ? 'the isolated pilot project' : project;
    throw new Error(`[${label}] Select the Firebase configuration for ${expected}.`);
  }
  if (env.EXPO_PUBLIC_ENABLE_GOOGLE_SYNC !== '1' || (pilotProject && env.EXPO_PUBLIC_ENABLE_PAYWALL !== '0')) {
    throw new Error(`[${label}] Enable Google Sync${pilotProject ? ' and disable the paywall' : ''}.`);
  }

  const required = env.EAS_BUILD_PLATFORM === 'ios'
    ? [...googleConfigKeys, 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID']
    : googleConfigKeys;
  const missing = required.filter((key) => !env[key]?.trim());
  if (missing.length) {
    throw new Error(`[${label}] Missing build settings: ${missing.join(', ')}.`);
  }
  return project;
}

module.exports = { assertGoogleSyncBuildEnv };
