# iPhone and Apple Watch 3.2.1 (77) — App Store release

App Store Connect reports `READY_FOR_SALE` and build 77 `VALID` on 31 December 2026. The accepted IPA was uploaded on 24 December. The release adds links on selected words, retention of links through paste and sharing, prior recipients first, and a check for delivery to a compatible recipient client.

The 3.2.0 release (build 75, confirmed in App Store Connect) introduced optional free iPhone sync. Capture, reading, Find, sync and sharing remain free. Ask with AI includes 5 questions each month, or 300 with Chinotto Pro. Original audio remains on the capturing device. Older iPhone 3.1.5 clients (store build 64) may still require Pro for sync.

The release record identifies build 77, with production OTA runtime `f1d395129a04169276708aa60900708fc81ba56e`. The archived IPA checksum matches its upload receipt. The local release worktree is based on `0ade96246fbcf6a59d43e93b9f0336026f5f2562` and contains extensive uncommitted changes. The exact build-time source tree remains unverified. Public `main` still has version 3.1.5 and the earlier purchase-gated implementation. See [desktop release alignment and compatibility checks](https://github.com/probnaya-work/chinotto/blob/docs/3.2-release-alignment/docs/release-alignment-3.2.md) for the channel mapping and verification plan.

# iPhone 3.1.2 (55) — App Review submission

Build 55 includes Safari sharing, shared-text Find, one-step AI reply paste, the
refined AI handoff, the Settings pull clearance, and haptics for the Settings
threshold and locked capture. It builds from `330150e`. The animated introduction
was deferred to a separate change.

Xcode archived and exported the build. The five app and extension bundles were
verified as signed 3.1.2 (55) with matching dSYMs. TypeScript passed and Jest passed
1,010 tests across 147 suites, with one skipped test. Apple accepted the upload
and reported `VALID`. Physical haptic feel was not tested.

App Store Connect confirmed `WAITING_FOR_REVIEW` on 3 December 2026 at 02:51 UTC.
Release is manual. The English listing and review notes were read back, and the
AI screenshot was processed and placed after Line and before Mac. Its headline
is “Ask AI. Keep the answer.” The screenshot shows the fictional morning without
screens example, which also appears in the listing copy.

# iPhone 3.1.2 — TestFlight capture candidate

Voice recordings without a transcript now show a compact upright status, and the Record
keeps its measured width while scrolling. The Settings hint wraps above the Record at
large accessibility text sizes. A failure to load the local meaning model is reported as
unavailable. Safari page titles remain source metadata when no text was selected.
Ask with AI can save a pasted answer as a separate continuation marked AI reply.

## Build 54 — paste AI replies

The system Paste button saves an answer directly as an AI reply linked to the original
thought. The reply form, source-link field and second Save action are removed. A failed
save retains the pasted answer for retry, including across Record relocking. Clipboard
text is accepted through an explicit paste action.

TypeScript passed. Jest passed 1,005 tests across 147 suites with one skipped test.
The iOS Simulator Release build and the signed iOS Release archive passed. All five
bundles use 3.1.2 (54), with verified distribution signatures and native dSYM UUIDs.
Apple validated and processed the upload; App Store Connect confirmed `VALID` and
`IN_BETA_TESTING` for Team (Expo). What to Test is saved in English and Russian.
Native Paste interaction and the new control's device layout still require physical
iPhone verification. Release source: `9c2ce75`.

## Build 53 verification

Xcode 27.2 archived and exported the Release configuration with the existing production
environment. The iPhone app, Home Screen widget, share extension, Apple Watch app and
watch face complication all use version 3.1.2 (53). All five distribution signatures and
native dSYM UUIDs were verified. Apple validated the IPA without errors and accepted the
upload on December 3, 2026. App Store Connect confirmed `VALID` and `IN_BETA_TESTING`
for the existing internal group, Team (Expo). What to Test is saved in English and Russian.

TypeScript passed. Jest passed 999 tests across 146 suites with one skipped test.
The normal and maximum Dynamic Type layouts were inspected on the iPhone 17 Pro simulator,
iOS 27.2. Real speech playback, local transcription and meaning matching, and incoming
ChatGPT sharing remain for physical iPhone testing. Release source: `516d55c`.

# iPhone and Apple Watch 3.1.1 (build 52) — released December 1, 2026

Chinotto on Apple Watch records a thought with one tap. During capture, the screen shows the waveform, elapsed time, and a stop control. A circular complication starts recording from a compatible watch face. The watch keeps the original until the paired iPhone confirms it has saved the recording in the Record. Cloud sync is independent of Watch delivery.

This release includes the iPhone changes shipped in 3.0.1. See the [English store copy](store-description.txt) and [App Review steps](app-store-review-notes.txt). Physical Watch-to-iPhone delivery is still awaiting verification.

## Build 52 verification

Xcode 27.2 archived the Release configuration. Apple validated the signed distribution IPA. The iPhone app, Home Screen widget, share extension, Apple Watch app and watch face complication all use version 3.1.1 (52).

TypeScript passed. Jest passed 947 tests across 138 suites with one skipped test. All nine native Watch tests passed.

Build 52 passed App Review and became available on December 1, 2026. The [App Store listing](https://apps.apple.com/us/app/chinotto/id6761345307) includes the English release notes and two Apple Watch screenshots.

# iPhone 3.0.1 — Chinotto Quiet

Add the medium or large Chinotto Quiet widget to a Home Screen page. Tap **What arrived?** to open the text editor or the sage disc to record a thought. Both save to the local Record. The widget shows the date and capture controls, keeping past thoughts private.

For an optional Quiet page, follow **Chinotto Settings → Quiet Home Screen**. Select a Home Screen page for Personal Focus in iPhone Settings. Turn Personal on in Control Center, open Messages from that page and swipe Home to return to it. Turn Personal off to bring back the usual pages. The same widget works on an ordinary page.

This iPhone update also restores the **Widgets → preview** entry in Settings and dismisses the capture keyboard while Settings or the launch animation is visible. [Quiet setup and device checks](quiet.md) cover the physical iPhone and simulator scenarios.

## Build 51 verification

Xcode 27.2 archived the Release configuration. Apple validated the distribution IPA. Its signed bundles are the iPhone app, the Home Screen widget extension and the share extension, all version 3.0.1 (51). The EAS production iOS build counter is 51.

On the iOS 27.2 simulator, the guide and widget preview opened from Settings. Opening Settings dismissed the capture keyboard and preserved the draft. The first cold-widget check immediately after installation could not locate the widget. After launching Chinotto once, a cold tap focused the text editor. A separate cold voice test reached the microphone-permission recovery screen. An unsent draft in Messages and a saved thought in Chinotto both returned to the widget page on swiping Home. A read-only query found exactly one copy of the test thought.

TypeScript passed. Jest passed 936 tests across 136 suites with one skipped test. The six English iPhone screenshots matched the approved files by checksum and order.

# iOS 3.0.0 (local build 46) — source integrated 22 November 2026

The 3.0.0 source is in `main`: [#6](https://github.com/probnaya-work/chinotto-mobile/pull/6) brought the mobile baseline, [#9](https://github.com/probnaya-work/chinotto-mobile/pull/9) added the iOS thought actions menu, and [#10](https://github.com/probnaya-work/chinotto-mobile/pull/10) integrated the remaining changes from #7 and #8. The integration merge is `d22d6fa`.

The iOS release source uses version 3.0.0 and local build 46. EAS assigns the distribution build number. This records source integration; it does not establish a new TestFlight upload or App Store release. Android preparation is tracked separately below.

## Record and runtime changes (shared implementation)

- Find remembered words with Unicode-aware evidence and a visible entrance that preserves unfinished capture.
- Return to an older thought with a dated explanation. Continue it as a new moment in the same Line.
- Request a possible connection through shared words, compare dated original passages, and dismiss a pair.
- Quiet reading puts secondary controls away while keeping Continue available. The reader reflows for larger system text sizes.
- Read with the warm light appearance and lifted contrast.
- Move the shared dependencies to Expo SDK 58, React Native 0.88, and React 19.3.

## iOS additions

- Set a reminder on a thought, manage the date and preview, and reopen the thought directly from its notification.
- Opt in to discreet Return alerts in Notifications. The device-local choice starts off and spaces alerts at least seven days apart.
- On supported iPhones, compare meaning on-device through Apple's Natural Language framework when no lexical connection is found.
- On iOS 26 and later, use the reader's ellipsis menu for reminders, quiet reading, and connection lookup. Earlier iOS versions retain inline actions.
- Recent thoughts fit within the small, medium, and large Home Screen widgets. A thought opens directly in the reader, after device authentication when protection is enabled.

## Verification

Integration verification: 132 Jest suites passed (891 tests passed, one skipped), TypeScript passed, and the Expo dependency check passed. The reader regression also covers meaning lookup through the iOS 26 menu and the earlier inline action. GitHub CI passed for the final PR commit and the [merge into main](https://github.com/probnaya-work/chinotto-mobile/actions/runs/45071615201). Native builds, delivery, model quality, and physical-device acceptance for each platform remain separate checks; see [development](development.md) and [verification history](product-improvements.md).

# Android — in preparation, unpublished

Android has not been published. The shared Record changes and Expo SDK 58 / React Native 0.88 migration update the version being prepared for Android. This section tracks that work separately from the iOS 3.0.0 release.

- The shared work improves Find and word evidence, Returns, lexical connections, quiet reading, appearance, and larger-text reading.
- Local capture, retained audio, and the off-network voice policy were already implemented before the iOS 3.0.0 baseline and remain part of the upcoming Android app.
- Sync, iPhone widgets, Apple's native meaning model, and reminder alerts remain iOS capabilities. Android retains the available inline reader actions.

The shared `package.json` and `expo.version` currently read 3.0.0, while the committed Android `versionCode` is 3. These configuration values do not establish the public version or publication status of the upcoming Android app. Native Android build and device acceptance are separate from the JavaScript CI results above. See [development](development.md) and [Android platform decisions](unspecified-decisions.md#10-android).

# iOS 2.2.0 (build 45) — replacement submitted 15 November 2026

Build 45 replaced build 44 for the 2.2.0 submission with manual release. Remaining device acceptance is tracked in `product-improvements.md`.

- Protect reading with optional Face ID or your device code while keeping new capture available. A quiet Chinotto mark accompanies authentication and opening the Record.
- Choose a warm light appearance, lift contrast and use the iPhone's larger text settings.
- Preview and restore a Chinotto archive with dates, wording history, links and original audio, without duplicating moments already present.
- Keep continuation links and earlier wording across current iPhone and Mac clients when sync is enabled. Original audio stays on the device that recorded it.
- Find remembered words from a visible entrance at capture. Search handles Cyrillic and accented words more accurately.
- Revisit older moments when recent writing gives them a reason to return, starting in the first week.
- Improve compatibility with the iOS scene lifecycle.
- Home Screen widgets fit more of your recent thoughts while keeping the original layout.

# iOS 2.1.0 (build 43) — previous App Store release

- Export a portable ZIP of the local Record, including correction history and retained original audio. Export works offline; import and restore are not part of this release.
- Keep local capture available without an account. When optional sync is enabled, a removal on either device erases the local content on the other device. Pending offline deletions remain queued through restart and reconnect.
- Keep voice transcription across pauses and preserve recordings when words are unavailable. The first tap prepares microphone and speech permissions; a later deliberate tap starts recording. Locked capture and discard remain available.
- Improve Settings accessibility and wording, selected-row controls on narrow screens, and launch presentation. Add an expandable interaction reference in Settings for Find, voice, Continue, Correct, and date navigation.
- Let the small home widget preview the latest thought and the medium widget show two recent thoughts while keeping capture one tap away.

Find continues to use the existing interaction. The separate Find affordance study is not included in the production surface.
