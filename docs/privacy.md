# Privacy

Chinotto Mobile is **local-first**. Your thoughts stay on your device in SQLite. Capture and search work without any network connection.

## Your data

- **Ask with AI** sends the selected thought, its saved quotation and your question to Google Gemini through Chinotto only after you press Send to Google Gemini. Opening the panel checks the authenticated allowance without sending your thought. Source links are off by default, even for a thought containing only a link. Review the text and the displayed link before sending. Private invitations are withheld and source link parameters and the part after # are stripped. A link’s path or a copied quote can still contain private details. Save with this thought adds the returned text to your local Record. The service keeps monthly counts under a hashed account identifier without the content of requests. The same allowance applies across devices. A purchase or restore links a random customer identifier with RevenueCat to check Pro. The store receives no thought or question. Confirming Report reply sends only the displayed reply under your account to Chinotto for review. A reply can repeat parts of the question.

- **Record text** is stored on the device by default. With optional sync on supported builds, text, earlier wordings and continuation links are also stored in the synced copy. It is not sent to analytics or included in crash-style telemetry.
- **Possible connections** use excerpts from the local Record only when you ask. On supported iPhones, Apple's Natural Language model can compare their meaning on-device. iOS may download language model files. Compared excerpts and model vectors stay on the phone, and Chinotto does not save the vectors.
- **Export** — Settings can prepare a portable ZIP of the local Record, including correction history and retained audio. It works offline and opens the system share interface. The Record can be restored from it on iPhone or Mac; accounts and device settings are not included.
- **Account deletion** — when signed in for sync, Settings → privacy & protection → delete cloud account removes the synced Record, devices, contact relationships, pending invitations, blocks, reports, delivery receipts and Firebase account. Local thoughts, exports and recipients’ copies remain. Store renewals are cancelled separately. See [account deletion](https://getchinotto.app/privacy#delete-account) for assistance without the app.

## Voice

- **On iPhone, transcription runs only on the iPhone.** Chinotto uses Apple's speech recognition with on-device recognition required, and only when the iPhone supports it for the language. When it does not, or when speech recognition is not allowed, the recording is kept without a transcript and nothing is sent anywhere; it is read back on the device later, once, if local recognition becomes available.
- **Apple Watch** holds recordings for transfer to the paired iPhone. The audio does not join cloud sync.
- **Recordings stay in the app's local data** and are not part of sync; only the transcribed text syncs. iCloud Backup may include the app's local data.
- **Removing a recorded thought** deletes its recording and transcript from this iPhone once the few seconds to bring it back have passed.

### On Android

- **Recordings are made and kept on the phone**, in the app's own storage, whatever happens to recognition.
- **Words come only from Android's on-device recogniser, and only where the phone shows it cannot reach the network**: Android 13 or later, the system's on-device recognition service is a system app without the `INTERNET` permission, it reports no online languages, and the language is already installed. Chinotto never uses Android's default recogniser, which may send audio to a server, and never downloads a language on your behalf.
- **Otherwise the recording is kept without words** and nothing is sent anywhere; it is read back on the phone later, once, if all of the above becomes true.
- **Microphone access** is requested when you first record.
- **Removing a recorded thought** deletes its recording and transcript from the phone once the few seconds to bring it back have passed.
- Android saves captures on the phone. On builds with Google sign-in, you can enable sync, send a thought to a contact, or ask Gemini about a selected thought. Original audio stays on the phone.

## Optional sync

When you enable free sync and sign in with Apple or Google on supported builds, Record text, earlier wordings and continuation links can sync with Chinotto desktop via Firebase. Capture and reading work offline. Sharing and online answers require an account.

Removing a thought erases its wording, history, relationships and derived material on this device after the eight-second undo window. If sync is on, the removal reaches your other signed-in devices; original audio stays local to the device that recorded it and is erased there. This version replaces the synced document with a deletion timestamp. Older clients may leave removed text in the cloud until the account is deleted. This change does not purge existing copies retroactively.

## Local reminders and Return alerts

iPhone reminders use local iOS notifications. The system receives an opaque identifier, a delivery time, the app name, and generic alert wording. Thought text, excerpts, and original capture dates are kept out of the alert. Discreet previews show only “Open Chinotto”; turning them off permits a generic reminder sentence.

Reminder times and notification preferences belong to this device and are excluded from sync and Record archives. A chosen time can also be kept for use inside Chinotto when system alerts are unavailable or unwanted.

Return alerts have a separate device-local switch, off by default. When enabled, an evidenced Return can receive a discreet local alert, with alerts spaced at least seven days apart. Opening an alert checks that the Return is still valid. Following a reminder or widget thought link waits for authentication when device protection is enabled.

## Analytics (opt-in)

Analytics are **off by default**. You can turn them on or off in Settings → privacy & protection.

When enabled, Umami receives event names, counts, screen dimensions and a temporary session identifier. Usage analytics excludes:

- the text of your thoughts
- your search query
- personal identifiers

Analytics help understand how the app is used. You can turn them off at any time in Settings.


## Optional device protection

You can protect reading the Record with Face ID / Touch ID or your device code on iPhone,
and Touch ID or your Mac password on Mac. Protection is off by default. Changing the setting
requires system authentication; Chinotto does not collect biometric data or store a separate PIN.
The Record locks on cold launch and after you leave the app. You can still capture a new thought.
The setting is local to each device and does not change your sync account.

Protected history, search and playback stay hidden until authentication. iPhone widgets show
capture only while protection is enabled. Chinotto covers private content for background previews.
On Mac, outgoing sync reads wait until the protected Record is reopened; new captures are kept
locally. This access control does not encrypt the database, backups, exports or cloud storage.
An export is a plain copy under your control and can be read outside Chinotto.


## Restoring an archive

Archives are verified locally and previewed before any thoughts are added. Existing or previously
removed IDs are skipped. A consistent database recovery copy is kept on this device before a
nonempty restore; it is not uploaded or encrypted by device authentication. Temporary archive
staging is removed after use or retried on launch. The file picker may download a ZIP from your
chosen Files provider. Chinotto itself does not send archive contents to a server. If sync is
already enabled, restored text/history/links join its normal sync path; original audio stays
local. See [portable archives](record-archive.md) for recovery locations and compatibility.


### Sharing with contacts

Creating an invitation stores your chosen name and a one-use code in Firebase. The code travels in the part of the private link after #. Give the link to the person you want to invite. They can preview your name and accept within seven days. You can then see each other's chosen names and send individual thoughts. Sending places the selected text and its included links in the other person's account. Their copy survives edits, contact removal and deletion of your account.

Blocking disconnects both accounts and prevents a new connection. Your block list stores the blocked account ID and chosen name. Unblocking does not reconnect you. A confirmed contact report sends both account IDs and the time without a thought. Account deletion removes your own reports and blocks.

Sharing history keeps the recipient's chosen name, the original thought ID, a content hash
identifying the sent version and the send time in the sender's account. A compatible iPhone
client confirms receipt only after saving its copy locally; an offline confirmation stays
on that phone until it can be sent. This confirms delivery, not reading or acceptance.
Only the sender and that delivery's recipient can access its confirmation.

### Application updates

Builds configured for Expo updates contact Expo's update service to check for compatible
application code and assets. The runtime fingerprint controls native compatibility. Record
text, link contents and sharing history are not included in update checks.
