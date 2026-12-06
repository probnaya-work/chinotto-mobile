/**
 * What this phone can actually do, in one place.
 *
 * The Record was built on an iPhone, and several of its surfaces stand on native code that
 * Android either has in its own form (tap-to-record and playback, `modules/chinotto-voice`)
 * or does not have at all (the home widget, the alternate app icon, sync). A surface that
 * offers what is missing either fails under the finger or claims something false — a widget
 * that is not there, a sync that cannot be set up.
 *
 * So the surface asks here rather than checking the platform itself, and what is missing is
 * simply not offered — the UI stays minimal, and the gaps are recorded in
 * `docs/unspecified-decisions.md` §10 rather than listed to the person.
 *
 * On iOS every answer is what the shipping app already assumes, so nothing about the iPhone
 * surface changes. Sync is off on Android for a different reason from the others: it is not
 * missing code but an undecided identity and entitlement model — see
 * `docs/unspecified-decisions.md` §10.
 */

export type PlatformCapabilities = {
  /** How the surface names this device: `this iphone`, `this phone`. */
  deviceNoun: string;
  /**
   * Whether the update gate may run: the soft notice, the forced screen, settings' `up to date`.
   * Every one of them points at a store listing, so it runs only where a live one exists.
   */
  updateGate: boolean;
  /** Hold-to-speak: recording, and the transcript drafted from it. */
  voice: boolean;
  /** Hearing a retained recording back. */
  playback: boolean;
  /** A home-screen widget this app actually ships. */
  homeWidget: boolean;
  /** Choosing between the alternate app icons. */
  iconChoice: boolean;
  /** Whether sync can be set up from this phone at all. */
  syncSetup: boolean;
  /** What the share sheet can send in. */
  shareKinds: string;
  /** How the surface names the system, in `… in ios settings`, `android will ask …`. */
  systemName: 'ios' | 'android';
  /** Settings › privacy: what happens to the words, and only what actually happens. */
  privacyLine: string;
  /** Settings › privacy: how speech becomes words here. Null where the line above says it all. */
  voicePrivacyLine: string | null;
  /** Settings › why chinotto: the argument, in paragraphs, true of this phone. */
  manifesto: readonly string[];
};

const IOS: PlatformCapabilities = {
  deviceNoun: 'iphone',
  updateGate: true,
  voice: true,
  playback: true,
  homeWidget: true,
  iconChoice: true,
  syncSetup: true,
  shareKinds: 'a page or a selection',
  systemName: 'ios',
  privacyLine: 'the words stay on this phone unless sync is on, and then only go to your own devices.',
  voicePrivacyLine: null,
  // The published getchinotto.app manifesto, including the iPhone and desktop roles that
  // are true on this platform. Keep Android's capability-safe adaptation below separate.
  manifesto: [
    'Chinotto is for thoughts that stop mid-sentence — and for returning to them when more has gathered around them.',
    'Most notes apps help you capture, organize, or find a note later.',
    'Returning to an unfinished thought — with more around it — is rarer:',
    'How do you pick up where you left off?',
    'Most notes apps keep the file. Chinotto keeps the return — the same line, later, with more weight.',
    'Each moment keeps its date. Continue adds a new moment, dated now. Correct changes the wording while keeping the original date and earlier words.',
    'On Mac, read back through the Record, follow a Line, or find words you remember. A Return brings an older moment back when recent writing gives it a reason.',
    'On iPhone, Chinotto is the pocket — capture with widget, voice, or share-in; Find and Continue are there when you want to pick something up.',
    'Not another notes app. A place to pick up unfinished thoughts months later.',
    'Capture needs no account. Optional sync uses Sign in with Apple to carry words, dates, Lines and wording history between iPhone and Mac through the cloud. Original recordings stay on the device that captured them.',
    'Local capture, reading, Find and audio playback need no subscription. Chinotto Pro enables iPhone sync. Sync on Mac is free; available iPhone plans and prices are shown before purchase.',
    'A private record of thoughts, encounters, and what continues between them.',
  ],
};

/**
 * Android, as it stands.
 *
 * `voice` and `playback` are `modules/chinotto-voice`: a recording is always kept, and it
 * becomes words only through a recogniser the phone shows cannot reach the network (see
 * `OnDevicePolicy.kt`). `homeWidget` waits on an Android widget; `iconChoice` on activity
 * aliases. There is no sync on Android, so the privacy lines say so plainly rather than
 * describing a sync that is not there. Android's share filter accepts text,
 * which carries pages and selections but not photos. `updateGate` waits on a live Play Store
 * listing: there is none, and an update notice with nowhere to send somebody is worse than
 * none — turn it on only once the listing is public and its URL is in Remote Config.
 */
const ANDROID: PlatformCapabilities = {
  deviceNoun: 'phone',
  updateGate: false,
  voice: true,
  playback: true,
  homeWidget: false,
  iconChoice: false,
  syncSetup: false,
  shareKinds: 'a page or a selection',
  systemName: 'android',
  privacyLine: 'what you write and what you say stay on this phone. none of it is sent anywhere.',
  voicePrivacyLine:
    'speech becomes words only through android’s on-device recogniser, and only where this phone shows that recogniser can’t reach the internet. otherwise the recording is kept here without words, and read again if that changes.',
  // The manifesto as chinotto.app now states it, less what Android does not do: no widget,
  // no sync, no desktop from this phone. Every sentence here is true of this app.
  manifesto: [
    'Chinotto is for thoughts that stop mid-sentence — and for returning to them when more has gathered around them.',
    'Most notes apps help you capture, organize, or find a note later. Returning to an unfinished thought — with more around it — is rarer: how do you pick up where you left off?',
    'Most notes apps keep the file. Chinotto keeps the return — the same line, later, with more weight.',
    'You capture without closing the thought. Structure can wait until you come back.',
    'On this phone, Chinotto is the pocket — type, tap the circle and talk, or share in from another app; find what came before when you have a minute.',
    'Not another notes app. A place to pick up unfinished thoughts months later.',
    'Your thoughts stay on this phone. Capture needs no account.',
  ],
};

export function capabilitiesFor(os: string, androidGoogleSync = false): PlatformCapabilities {
  if (os !== 'android') return IOS;
  if (!androidGoogleSync) return ANDROID;
  return {
    ...ANDROID,
    syncSetup: true,
    privacyLine: 'your words stay on this phone until you turn on sync. original audio stays here.',
    manifesto: [
      ...ANDROID.manifesto.slice(0, -1),
      'Capture needs no account. Optional Google sign-in lets your words, dates and Lines follow your cloud Record. Original audio stays on this phone.',
    ],
  };
}

export function supportsLiquidGlassMenu(os: string, version: string | number) {
  return os === 'ios' && Number.parseInt(String(version), 10) >= 26;
}

export function supportsMeaningSearch(os: string, version: string | number) {
  return os === 'ios' && Number.parseInt(String(version), 10) >= 17;
}
