# iPhone OTA updates

Configured on 24 December 2026 for the existing `@bogart-labs/chinotto-mobile` EAS project.
No update has been published by this change.

## First installation

The earlier iPhone binary has `EXUpdatesEnabled=false` and no `expo-updates` module. It cannot
receive this change over OTA. Install one new native build containing the linked text input
and Expo updates first. This also applies to the recipient if a delivery confirmation is
expected; older recipients can retain the copy but do not acknowledge it.

- `ios-ota-preview`: internal iPhone build, `preview` channel, production service environment.
- `ios-app-store`: App Store/TestFlight build, `production` channel, production environment.
- The 3.2.1 store build uses the committed `production` request header and production services. The separate 3.2.0 (76) owner build uses `preview`.

Use the existing signing/build workflow. `ios/` is committed: do not regenerate it with
`expo prebuild --clean`. `pod install --project-directory=ios` installs the updater and its
resource-generation phase. The committed native runtime sentinel is `file:fingerprint`;
Expo generates the fingerprint resource when building.

Both channels were created in EAS with their same-named branches. Production environment
variables now include the existing Google Sync flag/project and public OAuth client IDs
from `eas.json`, alongside the existing Firebase and RevenueCat settings. This matters because
`eas update --environment production` does not load a build profile's `env` overrides.
No credentials were rotated or created.

## Publish a compatible change

After the first native installation and preview acceptance:

```sh
pnpm typecheck
pnpm test --runInBand
pnpm update:ios:preview --message "Describe the exact change"
```

Test that update on a build configured for `preview`, including a cold restart. Keep the
same native source and production environment when publishing the accepted code:

```sh
pnpm update:ios:production --message "Describe the accepted change"
```

Publishing is an external delivery action and requires the owner's authorization for that
change. These commands are documented, not automatically scheduled or run by this work.

The `fingerprint` policy derives the runtime from native sources and native dependencies.
Changing native code/libraries requires a new native build; do not override the fingerprint
to force an incompatible update onto an older binary. Keep platform, environment and source
revision with every update receipt.

Updates check at launch with no network wait before opening the existing app. A downloaded
update applies on a later cold start. There is no forced `reloadAsync`, so editing is not
interrupted. Expo's anti-bricking and launch recovery remain enabled.

## Rollback

Keep the published update-group ID. Review its branch/runtime, then use:

```sh
eas update:rollback UPDATE_GROUP_ID --platform ios --message "Reason for rollback"
```

The CLI republishes the previous group or rolls back to the embedded bundle if none exists.
Database changes must remain compatible with the code being restored; an update rollback
does not undo SQLite migrations.

See Expo's [setup](https://docs.expo.dev/eas-update/getting-started/),
[runtime compatibility](https://docs.expo.dev/eas-update/runtime-versions/) and
[environment configuration](https://docs.expo.dev/eas/environment-variables/).
