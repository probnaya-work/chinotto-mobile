# iPhone links, delivery history and OTA — 24 December 2026

## Scope and implementation

Prepared in the isolated `feat/iphone-inline-links` worktree, based on mobile
`origin/main` at `0ade962`. Earlier dirty main/mobile/desktop worktrees were preserved.

- Native selection menu: Add/Edit/Remove Link and Open Link while correcting a thought.
  Ordinary taps retain their editing purpose. Opening uses the existing draft state.
- Native HTML/RTF paste and rich copy retain title/destination pairs; plain clipboard text
  retains destinations using labelled-link syntax. The same existing body string survives
  capture, correction history, reopen, sync, archives and independent contact copies.
- Reader/recipient previews show tappable labels and bare URLs. Link attributes are the
  only rich formatting retained; there is no WebView or formatting toolbar.
- A thought shows who it was shared with. The recipient picker retains per-version history,
  distinguishes earlier versions and recovers old current-version send receipts when possible.
- `sent` is the atomic server commit. `received` is a recipient acknowledgement after local
  SQLite persistence, retried through a durable, account-bound outbox. It does not claim that
  the person read or explicitly accepted the note. Earlier deliveries have no retroactive
  device acknowledgement; unknown status remains unknown.
- OTA is configured with `expo-updates`, native fingerprint runtime compatibility and
  separate EAS `preview` / `production` channels. Both channels were created and verified
  in the existing EAS project. Public Google Sync configuration was aligned with the existing
  production environment. No credentials were created or rotated.

The matching backend rules and emulator tests are in sibling
`chinotto-delivery-receipts-20261224`, branch `feat/contact-delivery-receipts`, based on the
desktop contact-sharing branch `origin/beta/desktop-320` (`56add6a`). Desktop `main` predates
that sharing contract. The original uncommitted rules were not overwritten.

## Verification

- TypeScript checks passed.
- Jest: 164 suites passed, 1,087 tests passed and one existing test skipped. Coverage includes
  exact link retention through real SQLite writes/reopen/correction/receipt, recipient status,
  legacy send recovery, per-version history, durable retries, account changes and migration.
- The native `UITextView` was compiled against the iOS Simulator SDK. Eight UIKit tests passed, exercising
  attributed-link round trips, three-link HTML paste and rich copy, plain-text paste, selection
  actions, stale JavaScript values, empty paste, multiline links, undo/redo and focus requests
  without a legacy React bridge.
- The complete Chinotto application built successfully for iOS Simulator, including the
  linked text input and the updater, with code signing disabled. This ran on an available Mac;
  it is not a Linux/Xcode build or a signed physical-iPhone installation.
- Local demo Firestore emulator: 17 rules checks passed, covering legitimate delivery/receipt,
  cross-account denial, sender spoofing, immutable timestamps and missing-copy denial.
- iOS production-environment export succeeded: Hermes bundle and 21 assets were generated.
- Expo's official config generator agrees with the committed native updater settings;
  the production runtime resolves through the generic-workflow fingerprint policy.

The complete application was subsequently launched on the dedicated `Chinotto Links QA`
iPhone 17 Pro simulator (iOS 27.2). A local demonstration note with the three article links
was added only to that simulator. Manual checks verified title links in the reader and
correction field, opening the first article in Safari and returning to the unchanged draft,
and the text selection menu's Add Link action opening the URL dialog. No note was shared
and no recipient receipt was fabricated. Physical-device and two-account delivery acceptance
remain pending.

The first full-app launch exposed a React Native registration conflict: the custom native
view used standard TextInput event names as direct events while React Native registers them
as bubbling events. Its private native events now use the `onLinked…` namespace, with the
public TextInput callback interface preserved by the wrapper. After that fix, TypeScript,
the five focused JavaScript tests, all eight UIKit tests and the complete simulator build
passed; the actual application rendered and was exercised as described above. Native tests
use a separate synthetic UIKit test host, not the owner's private Record.

Screenshots: [reader](internal/verification/iphone-links-20261224/linked-note.png) and
[selection menu](internal/verification/iphone-links-20261224/add-link-menu.png). The simulator
and its local Metro server on port 8098 were left running for owner review.


## Owner review: compact sharing and contacts visualization

The owner found the first delivery UI too verbose and requested symbols plus a Chinotto-style
visualization above the contact list. Recipient rows and the note summary now use a check for
received copies and a clock for pending acknowledgement. Unknown legacy receipts retain a dash;
sharing of an earlier version retains a return arrow. VoiceOver labels retain the complete meaning,
and a long press on a recipient status opens its short explanation. Detailed dates/history are
collapsed by default. Receipt still means durable local arrival, not reading or acceptance.

The directory and recipient picker reserve spare vertical space for a single decorative
Chinotto contour. The artwork has no contact or delivery inputs and collapses as the rows fill
the viewport. Both screens use a virtualized alphabetical list and a pinned name search.
Focusing search puts matching rows directly under the field. Contact-specific delivery symbols
remain on recipient rows.

Manual simulator checks exercised the compact note summary opening sharing, history expansion
and collapse, and both contacts visualizations. The summary sits outside the thought-selection
press target so it receives its own touches on iPhone. The four focused suites passed ten tests,
then the complete Jest suite passed 164 suites / 1,087 tests, with one pre-existing skip.
TypeScript passed. No native change was needed for this UI revision.

The showcase uses the real Focus, SharingStatus, Contacts and contact-picker components, with
local synthetic snapshots in the ignored `docs/internal/sharing-preview-20261224` project on
port 8099. Its mutating contact operations reject, and it has no live account or Firestore
connection. The sample names/statuses are not evidence of delivery to the real people. The
owner's ordinary simulator Record is preserved separately and its server remains on port 8098.

The directory was also exercised on an iPhone 17 Pro simulator with three and one hundred
synthetic contacts. An XCUITest scrolled to the final name, searched for it from the bottom
of the list and opened the matching contact. The component regression test covers filtering,
selection, zero results and clearing the search.

Directory captures: [three contacts](internal/verification/iphone-links-20261224/contacts-3.png)
and [one hundred contacts](internal/verification/iphone-links-20261224/contacts-100.png).

## Delivery state

The following records the preparation state before the later 24 December release work. The receipt rules were subsequently deployed under separate owner authorization and read back. Build 77 was submitted and is now available in the App Store. The 31 December source recovery and regression integration performed no deployment or submission.

No production OTA was published, no App Store/TestFlight release was submitted, and the
new Firestore receipt rules were not deployed. The owner's installed app has not changed.

One new native iPhone build is required before OTA can work: the earlier binary explicitly
disables updates and lacks the native updater and linked editor. Install a preview build
first, verify capture/selection/paste/save and two-device delivery, then distribute the accepted
build. Deploy the prepared backward-compatible receipt rules before sending the new metadata.

Subsequent compatible JavaScript/assets can use the commands in [OTA operations](ota-updates.md).
Native changes continue to require a new build. No forced reload interrupts active typing.
