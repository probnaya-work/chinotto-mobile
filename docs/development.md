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

The iOS release target is 3.0.0 with local build 46. Android is still in preparation and unpublished. The shared `package.json` and `expo.version` currently read 3.0.0; Android `versionCode` is 3. These are the current source configuration, not a declaration of an Android 3.0.0 release. Production EAS builds use remote version management and auto-increment (`eas.json`); read the resulting platform build number from EAS when recording a distribution build.

Before Android distribution, build the native app and verify local capture, voice permission and off-network recognition, audio playback, incoming text sharing, Back navigation, and the shared reader at large text sizes.

Before iOS distribution, verify notification permission and delivery, cold/warm notification and widget entry, protection cancellation/retry, meaning-model availability and quality, the native thought actions menu, large text, VoiceOver, and Reduce Motion. A merge or passing JavaScript CI does not complete native acceptance. Keep build/upload/release evidence with the [release notes](release-notes.md).

## Contributing

- Product scope, commit convention, and agent contract: [`AGENTS.md`](../AGENTS.md)
