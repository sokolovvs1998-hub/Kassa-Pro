# SQLite migration gate (develop/v3)

SQLite snapshot storage is enabled only in the isolated Android package ending in .beta. Browser previews and the release package retain localStorage. The production branch remains untouched.
- Copy all five existing raw strings on first launch, keeping WebView originals untouched; do not reimport on later launches.
- Save, restore and reset the active SQLite snapshot and its recovery slots atomically using compare-and-set.
- Never silently fall back to stale WebView data. Recovery screen allows export of old WebView raw data if native initialization fails.
- Real and demo namespaces are separate. Native storage uses bounded BLOB reads. This is snapshot SQLite, not normalized tables or at-rest encryption.
- Old localStorage remains a pre-migration snapshot, including after resetting the SQLite store. It is not a live backup, nor safe to downgrade into without export/import.

Remaining release gates: native instrumentation and device migration tests, Android compile/signature confirmation, large-history profiling, restart and corruption recovery, export/import, and explicit release approval. Do not install experimental APK over production.

Native instrumentation is now configured in `sqlite-native.yml` for isolated beta emulators: reopen persistence, stale CAS, demo isolation, large UTF-8 snapshot, invalid scope. It deliberately deletes the emulator database only. Run results must be checked; this is not a physical-device migration test.

## Installation and signature
Distributable beta uses a separate non-debuggable `beta` build type and independent permanent certificate. The existing stable signing key is not used. Provisioning stores only an encrypted PKCS12 and its public certificate digest in develop/v3. It reuses existing protected wrapping/store passwords; missing secrets fail closed. The build verifies the pinned fingerprint and package name before publishing an artifact. Earlier ephemeral debug APKs may require a one-time export, uninstall of **beta only**, then install/import. Do not uninstall production or Kassa1. No automatic release from develop/v3.

## End-to-end migration test
`WebViewMigrationTest` seeds the original WebView origin with a synthetic legacy record and recovery copy, launches the real MainActivity, verifies migration and unknown fields, saves, recreates the Activity, and checks restart persistence. The fixture refuses to run on non-emulator or non-debug builds. The previous five native storage tests passed; end-to-end migration requires its own CI result. Never run destructive fixture tests on a real device with data.

The signed beta artifact is accepted only if `verify-beta-signature.cjs` finds exactly one signer with the pinned certificate digest. The checker supports both legacy and modern apksigner output and rejects public-key-only or conflicting digests. The build separately rejects debuggable APKs.

## Family beta publication and update procedure
The isolated beta displays its native installed version and opens only the fixed GitHub family-beta release search in the external browser. It does not grant network access to the finance WebView, transmit account data, download an APK automatically or request installation permissions. The same package, permanent certificate and monotonically increasing beta workflow run number are retained. The version label is 3.0.x-beta.
 
Before approving a release, check the five successful workflows on the exact candidate SHA, physical Samsung restart/offline/import/backup/update, and the APK package and version code in package.txt. To explicitly approve after device review, push a tag `family-beta-<versionCode>` pointing at that exact tested development commit. Example syntax (substitute real values): `git tag family-beta-123 <tested-commit>`, then `git push origin family-beta-123`. The tag workflow verifies the test status, downloads the exact original signed APK artifact, rechecks checksum, certificate, package, non-debuggable status and version code, and publishes a versioned prerelease without changing the stable latest release. No automatic release on ordinary development pushes. Existing releases are never replaced. If the artifact expired, produce and test a fresh candidate instead.
 
Native test CI resolves instrumentation dependencies before booting the emulator, retries resolution once against configured repositories, then runs the actual instrumentation with normal dependency resolution (UTP test-runner dependencies may only be requested at connected-test time). A dependency/build failure remains a failed gate, not a skipped test.

## External backup reminder
Native beta displays a non-blocking reminder if the populated personal database has no confirmed external full backup export, or its last confirmed export is at least 14 days old. Only a successful write, flush and close of a full JSON or encrypted backup records a timestamp in native private preferences; cancellation, failure, CSV, demo and web downloads do not count. The receipt is not a guarantee of continued availability of the file, and it is not stored inside the finance snapshot. Existing local recovery slots are unchanged. Physical document-picker cancellation and export/restore still require device verification.

All five candidate validation workflows now run on every develop/v3 push, including workflow-only changes, so the exact-commit publication gate can be satisfied without unrelated source edits. The application itself still uses offline bundled assets; online Gradle dependency resolution is only CI infrastructure.

## APK replacement regression
The native CI job now also builds two debug APKs from the same candidate source with version codes 101 and 102, on a fresh isolated emulator. It seeds a personal snapshot, recovery copy, separate demo scope and backup receipt, performs a real package replacement via adb install -r without clearing app data, and verifies persisted data and successful WebView startup. Both APKs use the same CI debug signing key. Explicit phase arguments are required; the ordinary instrumentation suite skips the two upgrade-only methods. This test is not a replacement for checking an actual update between two separately signed distributable family releases on the Samsung. The previous five-gate candidate f9f640f remains available for physical testing.
