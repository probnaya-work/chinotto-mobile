# Development

## Prerequisites

- Node.js (CI uses the current LTS line)
- pnpm 10.30.3, as declared in `package.json`
- Xcode and CocoaPods for native iOS work on macOS, or the Android SDK for Android work

The shared mobile source uses Expo SDK 58, React Native 0.88.1, React 19.3, TypeScript 6, and Jest 30. Exact dependencies and patches are pinned in `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml`.

## Run

```bash
pnpm install --frozen-lockfile
pnpm start
```

Use a native development client. This app includes custom native voice, widget, sharing, and meaning-search code that requires its own binary. Build and run the client for the target platform:

```bash
pnpm ios
pnpm android
```

Run `pnpm ios` on macOS with Xcode. Android supports local Record capture and on-device voice under its platform policy; sync, iPhone widgets, and reminders are iOS-only.

Use `.env.example` as the configuration reference and keep populated `.env` files local. Optional sync and production builds need their service configuration. The `bogart-labs` Expo owner in `app.json` is the existing EAS account identifier.

The native iOS project is committed. After dependency changes, update CocoaPods on macOS and review `ios/Podfile.lock` alongside the JavaScript lockfile. Preserve the share extension, widget target, and local native bridges when updating native configuration.

## Verify

```bash
pnpm typecheck
pnpm test --runInBand
pnpm exec expo install --check
```

`typecheck` is `tsc --noEmit`. Jest covers storage, sync helpers, and key UI flows. Both are what CI
runs on pushes to `main` and on pull requests (`.github/workflows/ci.yml`). The Expo dependency check is an additional local check.

Jest includes thought actions on iOS 26, lexical and meaning-based connections, local reminder and Return-alert policies, and widget links that wait for device authentication. Native builds and physical-device checks are separate from these automated checks.

## Apple Watch capture

The `ChinottoWatch` target contains the recorder and its circular complication.
The iPhone target embeds it and receives audio through `WatchInboxModule`.
Watch capture requires watchOS 10 or later. The complication opens recording;
an app-list launch presents the record button. The stop square saves the audio locally,
and the five-minute limit also keeps the recording. iPhone import preserves the
identifier and capture date and may transcribe the original audio on-device.

Run the Foundation-only spool and delivery-delay tests with Swift 5.9 or later:

```bash
pnpm test:watch-native
```

These tests exercise independent durable copies, duplicate delivery, partial
writes, cleanup, retry deadlines, and bounded backoff. Jest's
`record/__tests__/watchIntake.test.ts` covers the database import boundary,
including failed writes and arrivals during an active import.

On macOS, an unsigned compilation check for the Watch app and complication is:

```bash
xcodebuild -project ios/Chinotto.xcodeproj -scheme ChinottoWatch \
  -configuration Debug -destination 'generic/platform=watchOS' \
  CODE_SIGNING_ALLOWED=NO build
```

Build the companion through `ios/Chinotto.xcworkspace` after `pod install` in
`ios/`. Review the lockfile diff: ExpoWidgets currently embeds the workspace
path in its podspec, so its checksum changes between worktrees even with the
same dependency version. Watch builds need no CocoaPods of their own.

Delivery acceptance requires a paired physical Apple Watch and iPhone:
[Apple does not support `transferFile` in Simulator](https://developer.apple.com/documentation/watchconnectivity/wcsession/transferfile(_:metadata:)).
Check microphone denial and retry, complication entry, the stop square, the
five-minute limit, offline capture followed by reconnect, suspended/relaunched
apps, and a failed or missing phone receipt followed by redelivery. Verify one
dated voice fragment, playable audio, and removal from the Watch only after the
phone retains its copy. Retry timers run only when watchOS permits execution;
they do not guarantee a background delivery deadline.

### Local verification — 22 November 2026

On `feat/watch-capture`, finished transfers now retry while no phone receipt
exists. Corrected the iPhone bridge source paths and moved Watch embedding before
the Info.plist-processing scripts to eliminate an Xcode dependency cycle.
The complete Jest suite passed (134 suites, 903 tests passed, one skipped),
TypeScript passed, and all nine Swift spool/retry tests passed. The Watch app and
complication compiled unsigned for watchOS with Xcode 27.2. The complete iPhone
workspace also built unsigned for iOS Simulator (arm64 and x86_64), including the
Watch app and its complication. Physical-device delivery, recording, and
accessibility acceptance remain pending. These checks
do not constitute a signed archive, TestFlight upload, or release.

## Build

iOS releases ship via App Store / TestFlight (EAS or native `ios/` project in this repo).

Run the local Xcode archive command inside `eas env:exec production '<xcodebuild archive command>'` so Expo embeds the production Firebase and RevenueCat settings. An iOS Release archive fails if the Firebase values used by sync are missing. Check the signed app’s JS bundle for the configured Firebase API key, project ID, and app ID before upload, without printing their values.

When bumping marketing version or build number for store submission, update `app.json` and `ios/Chinotto/Info.plist` together (`CFBundleShortVersionString` and `CFBundleVersion`).

Before iOS distribution, verify notification permission and delivery, cold/warm notification and widget entry, protection cancellation/retry, meaning-model availability and quality, the native thought actions menu, large text, VoiceOver, and Reduce Motion. A merge or passing JavaScript CI does not complete native acceptance. Keep build/upload/release evidence with the [release notes](release-notes.md).

## Android closed testing

The candidate uses the shared Record from iPhone 3.1.2 build 55, the App Review submission. Check the same local workflows on Android: text and voice capture, Find, Continue, reading, text and link sharing, and Ask with AI with an explicit copy, share, or paste. Android voice retains the recording when offline recognition is unavailable. Android offers local capture without an account. iPhone widgets, Apple Watch, cloud sync, and reminder alerts require separate Android work.

Generate Android with `CHINOTTO_ANDROID_VERSION=1.0.0 pnpm exec expo prebuild --platform android --no-install`. The Expo 58 and React Native 0.88 toolchain uses Gradle 9.4.1, compile SDK 37, and target SDK 36. The Play package is `com.chinotto.mobile`. The Android production EAS profile sets `versionName` to 1.0.0 for the first Android release and uses a remote, auto-incrementing `versionCode` for each AAB. On 7 December the Android EAS counter was 9. The next AAB is expected to be 1.0.0 (10). Verify the actual code and the Play Console bundle inventory before submission to `alpha`.

Before enabling tester installs, verify on actual Android devices:

- Open directly into capture after the first launch, save offline, then restart and find the same thought. Check Continue, Back, TalkBack, and large text with the keyboard open.
- Deny and then grant mic access, record in airplane mode, and replay the retained audio after restarting. Check a device with on-device transcription available and one where the app should retain audio without words.
- Share selected text and a browser link into Chinotto while it is open and closed. Check that each share creates one entry, and that saving a pasted AI reply links it to the original thought.

Check the Android listing, screenshots, and Data safety answers against the signed build, then verify the opt-in link using a tester account. Keep device models, app versions, feedback, and fixes with the release evidence. For eligible personal developer accounts, [Google Play requires at least 12 testers opted in continuously for 14 days](https://support.google.com/googleplay/android-developer/answer/14151465) before requesting production access. Confirm the applicable requirements on the app's Play Console dashboard.

On 4 December 2026, TypeScript, 147 Jest suites (1,010 passed, one skipped), Android prebuild, and Android JavaScript export passed on the candidate. The local release build stopped before compilation because the Gradle wrapper could not fetch Gradle 9.4.1. The local SDK install contains Android 36 and lacks compile SDK 37. Native release build, device checks, and Play Console track status remain unverified.

A follow-up emulator check found a Pixel 6 AVD with Android 16 (API 36). The emulator exited before boot, including with a fresh writable AVD, and ADB could not open its local listener from the managed session. A focused Jest run passed all 34 tests for Android capture, Back navigation, microphone permissions, retained audio and transcription retry, and the AI reply flow. There was no running Android instance to install or exercise the app on.

On 4 December 2026, Play Console reported that it had published 3.1.2 (8) to Closed testing - Alpha before the attempt to remove it from review completed. It replaced 2.0.2 (6) on that track. After correcting the Android profile, Expo prebuild generated `versionName "1.0.0"`, and the config tests and TypeScript passed.

EAS built the signed 1.0.0 (9) AAB in [build 8d53be0a](https://expo.dev/accounts/bogart-labs/projects/chinotto-mobile/builds/8d53be0a-09f8-4f41-806f-2ddc8283b91f). [EAS Submit](https://expo.dev/accounts/bogart-labs/projects/chinotto-mobile/submissions/95ed6183-87b1-4bc5-93d3-42e2cbc2088b) succeeded, and Play Console showed 1.0.0 in the Alpha review queue. Availability to testers was pending at verification.

### Google sync development

The Android Alpha configuration defaults to local capture. A native test build enables optional
Google sync with `EXPO_PUBLIC_ENABLE_GOOGLE_SYNC=1`, the existing Firebase JS environment, and
`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. Use a test Firebase project with Google enabled and register
`com.chinotto.mobile` with the certificate for the build being exercised. A Play build uses the
Play App Signing certificate. Test with Google Play services on an emulator or device. Expo Go
cannot load the native Google SDK.

In a Google-enabled iPhone build, sign in with Apple or Google and link the other provider
from Settings. Add `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` for the test project and run
`pnpm configure:google-ios` before the local native iOS build. EAS runs this for the committed
iOS project. Check both directions: Apple on iPhone to Google on Android, and Google on Android
to Google on iPhone with Apple linked afterwards. Both routes must keep the original Firebase UID.

Use fresh test installations and the same isolated Firebase project on all pilot devices.
For the legacy 3.1.5 closed-pilot source in this checkout, set `EXPO_PUBLIC_ENABLE_PAYWALL=0`.
The 3.2 store release allows free sync independently of this flag. The phone waits for Firebase
to verify its device record before exchanging entries. Revoke a device from a second installation,
restart it, and verify that the local copy opens and the outbox stays pending.

The internal `sync-pilot` EAS build profile expects `chinotto-sync-pilot-20261207` and an
Android APK or an iOS internal build. Use a separate checkout with pilot Firebase and Google
settings in the profile's local `env` overrides. EAS preview settings remain available to other
builds. In that checkout, replace both `GoogleService-Info.plist` copies with the iOS file
from the pilot project. The config and iOS signing hook check the selected project, Google
client configuration and free Sync settings before building.

`google-sync-candidate` builds against the live `chinotto` Firebase project. It uses the checked-in
Google client IDs and the production EAS environment, including the iPhone paywall setting. Use
Google Play's signing certificates for Android OAuth. The internal pilot keeps its own Firebase
project and upload-key fingerprint. Confirm the signing certificate on the installed build before
testing Google sign-in. Store submission is a separate step after account linking and Sync pass.

## Contributing

- Product scope, commit convention, and agent contract: [`AGENTS.md`](../AGENTS.md)
