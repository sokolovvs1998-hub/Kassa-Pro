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
