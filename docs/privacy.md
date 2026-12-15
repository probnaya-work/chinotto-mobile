# Privacy

Chinotto Mobile is **local-first**. Your thoughts stay on your device in SQLite. Capture and search work without any network connection.

## Your data

- **Record text** is stored on the device by default. With optional sync on iOS, text, earlier wordings and continuation links are also stored in the synced copy. It is not sent to analytics or included in crash-style telemetry.
- **Possible connections** use excerpts from the local Record only when you ask. On supported iPhones, Apple's Natural Language model can compare their meaning on-device. iOS may download language model files. Compared excerpts and model vectors stay on the phone, and Chinotto does not save the vectors.
- **Export** — Settings can prepare a portable ZIP of the local Record, including correction history and retained audio. It works offline and opens the system share interface. The Record can be restored from it on iPhone or Mac; accounts and device settings are not included.
- **Account deletion** — when signed in for sync, Settings → Account → Delete Account removes your cloud data and Firebase account. Local entries on the device are kept.

## Voice

- **On iPhone, transcription runs only on the iPhone.** Chinotto uses Apple's speech recognition with on-device recognition required, and only when the iPhone supports it for the language. When it does not, or when speech recognition is not allowed, the recording is kept without a transcript and nothing is sent anywhere; it is read back on the device later, once, if local recognition becomes available.
- **Recordings stay in the app's local data** and are not part of sync; only the transcribed text syncs. iCloud Backup may include the app's local data.
- **Removing a voice entry** deletes its recording and transcript from this iPhone once the few seconds to bring it back have passed.

### On Android

- **Recordings are made and kept on the phone**, in the app's own storage, whatever happens to recognition.
- **Words come only from Android's on-device recogniser, and only where the phone shows it cannot reach the network**: Android 13 or later, the system's on-device recognition service is a system app without the `INTERNET` permission, it reports no online languages, and the language is already installed. Chinotto never uses Android's default recogniser, which may send audio to a server, and never downloads a language on your behalf.
- **Otherwise the recording is kept without words** and nothing is sent anywhere; it is read back on the phone later, once, if all of the above becomes true.
- **The microphone is the only permission**, asked for the first time you tap the circle.
- **Removing a voice entry** deletes its recording and transcript from the phone once the few seconds to bring it back have passed.
- There is no sync on Android: nothing you write or say leaves the phone.

## Optional sync

When you enable sync and sign in with Apple, Record text, earlier wordings and continuation links can sync with Chinotto desktop via Firebase. Sync is optional; the app remains fully usable without it.

Removing a moment erases its wording, history, relationships and derived material on this device after the eight-second undo window. If sync is on, the removal reaches your other signed-in devices; original audio stays local to the device that recorded it and is erased there. The cloud copy is marked removed, but its text and Record metadata remain in cloud storage until you delete the cloud account.

## Local reminders and Return alerts

iPhone reminders use local iOS notifications. The system receives an opaque identifier, a delivery time, the app name, and generic alert wording. Thought text, excerpts, and original capture dates are kept out of the alert. Discreet previews show only “Open Chinotto”; turning them off permits a generic reminder sentence.

Reminder times and notification preferences belong to this device and are excluded from sync and Record archives. A chosen time can also be kept for use inside Chinotto when system alerts are unavailable or unwanted.

Return alerts have a separate device-local switch, off by default. When enabled, an evidenced Return can receive a discreet local alert, with alerts spaced at least seven days apart. Opening an alert checks that the Return is still valid. Following a reminder or widget thought link waits for authentication when device protection is enabled.

## Analytics (opt-in)

Analytics are **off by default**. You can turn them on or off in Settings → privacy & protection.

When enabled, Chinotto sends only simple event names and numbers — for example “entry created” with the text length, or “search used” with the number of results. It never sends:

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

Archives are verified locally and previewed before any moments are added. Existing or previously
removed IDs are skipped. A consistent database recovery copy is kept on this device before a
nonempty restore; it is not uploaded or encrypted by device authentication. Temporary archive
staging is removed after use or retried on launch. The file picker may download a ZIP from your
chosen Files provider. Chinotto itself does not send archive contents to a server. If sync is
already enabled, restored text/history/links join its normal sync path; original audio stays
local. See [portable archives](record-archive.md) for recovery locations and compatibility.


### Sharing with contacts

Creating an invitation stores your chosen name and a one-use code in Firebase. The code travels in the private link’s fragment. Give the link to the person you want to invite. They can preview your name and accept within seven days. You can then see each other's chosen names and send individual entries. Sending places the selected text and its included links in the other person's account. Their copy survives edits, contact removal and deletion of your account.
