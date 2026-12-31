# Architecture

High-level overview of the Chinotto mobile app.

## Stack

- **Expo SDK 58 / React Native 0.88 / React 19.3** — iOS and Android app shells
- **TypeScript** — UI and business logic
- **SQLite (`expo-sqlite`)** — local storage and search

## Data model

The current Record stores **fragments** with immutable capture time, correction history, continuations, encounters and retained voice audio. The older `entries` table remains as a compatibility bridge for the deployed text sync contract. Capture requires no folders or documents.

## Local-first

SQLite on your device is the source of truth for capture and search. Entry text is not sent to analytics.

**Optional sync:** iPhone supports Sign in with Apple and Google sign-in when configured; configured Android builds support Google sign-in. Sync and contact sharing are free on iPhone from 3.2.0. Text can sync with compatible Chinotto desktop builds. Current clients also sync correction history and continuation links through additive [Record metadata](record-sync.md). Original audio remains local. Android is in closed testing.

## Project layout

```
record/       Record model, storage, voice and one-surface UI
storage/      Legacy entry repository and database boot
sync/         Background Firestore push/pull
widgets/      iPhone widget content and capture/thought deep links
ios/          Committed native app, extensions and ThoughtMeaning bridge
docs/         Public documentation
```

Maintainer-only specs and release checklists stay local (not in the public tree).

## Capture and sync

The UI saves fragments locally first. The bridge mirrors text into legacy entries for optional sync. The durable metadata channel carries authored history and links beside that legacy text. Sync runs in the background and never blocks typing.

On iPhone, `LinkedTextInput` uses a native `UITextView` for capture and correction. Native
selection actions attach, change, open and remove web links; HTML/RTF paste and copy preserve
their destinations. Only link attributes are retained. Labelled links are encoded in the
existing body string as `[label](https://destination)`, so the existing text sync, correction
history, archives and contact copies retain them. The reader renders labels and bare web
URLs as tappable links. No rich-text database column or WebView editor is added.

Contact copies have sender-owned delivery history. `sent` means the server committed the
copy. `received` means a compatible recipient client saved it locally and acknowledged it;
it does not mean read or explicitly accepted. A SQLite receipt outbox retries acknowledgements
through the existing background sync loop. History remains bound to the exact sent version.

The reader's optional connection lookup prefers visible word evidence. On iOS 17 and later it can also compare short passages through the device's Natural Language framework. The native module returns similarity scores and the reader displays the corresponding current originals. There is no model index to update during capture.

## Reader actions and local notifications

On iOS 26 and later, the native SwiftUI thought actions menu opens reminders, quiet reading, and connection lookup. Earlier iOS versions and Android retain the available inline actions. Both entry points use the same reader and connection model.

One-shot reminders store device-local intents and reconcile them with pending iOS notifications through `record/reminders.ts`. Notification preferences can pause those reminders or retain a time for in-app use. The independent opt-in Return-alert policy in `record/returnAlerts.ts` schedules a discreet alert four hours after a newly surfaced, evidenced Return, with at least seven days between scheduled alert times. Opening, dismissing, holding, or invalidating the Return retires its alert on reconciliation.

Notification responses and widget thought links use the existing reader entry path. They wait for authorized reading and for active editing or overlays to close, while preserving unfinished capture. Reminder intents and notification preferences stay out of sync and portable archives. See [privacy](privacy.md) for alert contents.

## Updates

Production builds check the App Store for updates. An in-app update screen may appear when a newer version is available (Firebase Remote Config policy).

The current native source includes `expo-updates`, with EAS channels `preview` and
`production` and the `fingerprint` runtime policy. Compatible JavaScript/assets download
in the background and apply on a later cold start; the app never forces a reload while
someone is typing. Existing binaries with updates disabled cannot acquire this support
over the air. See [OTA operations](ota-updates.md).


## Optional device protection

Device protection is off by default and local to each installation. System authentication opens
private reading and is required to enable or disable the setting; new capture remains available.
A native lifecycle cover protects previews before JavaScript can react. Backgrounding invalidates
the current read session, and successful answers from an older session cannot reopen it. Unsaved
wording remains in memory across a lock. This is an application access boundary, not database,
backup, export or cloud encryption. See [phase 4 verification](product-improvements.md#phase-4-local-result--15-november-2026)
for the remaining physical-device checks.


## Portable archives

Settings previews a validated Chinotto ZIP before restoring absent moment IDs. SQLite writes
are transactional and preceded by a consistent recovery copy. Original audio is staged,
verified and journaled independently; startup cleans interrupted installs before orphan audio
recovery. Imports preserve the durable model and regenerate local paths/indexes. See the
[archive contract](record-archive.md) for bounds, merge policy and compatibility.

Contact delivery UI uses shape-coded marks with full accessibility labels. Sharing history is
collapsed by default. The contacts visualization reuses local thought-contour geometry; ordinary
contacts show relationship nodes, while an individual thought shows only already-shared copies.
No receipt is inferred from a missing acknowledgement, and the general contact list carries no
per-thought delivery status.
