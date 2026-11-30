# SQLite migration gate (develop/v3)

SQLite snapshot storage is enabled only in the isolated Android package ending in .beta. Browser previews and the release package retain localStorage. The production branch remains untouched.
- Copy all five existing raw strings on first launch, keeping WebView originals untouched; do not reimport on later launches.
- Save, restore and reset the active SQLite snapshot and its recovery slots atomically using compare-and-set.
- Never silently fall back to stale WebView data. Recovery screen allows export of old WebView raw data if native initialization fails.
- Real and demo namespaces are separate. Native storage uses bounded BLOB reads. This is snapshot SQLite, not normalized tables or at-rest encryption.
- Old localStorage remains a pre-migration snapshot, including after resetting the SQLite store. It is not a live backup, nor safe to downgrade into without export/import.

Remaining release gates: native instrumentation and device migration tests, Android compile/signature confirmation, large-history profiling, restart and corruption recovery, export/import, and explicit release approval. Do not install experimental APK over production.

Native instrumentation is now configured in `sqlite-native.yml` for isolated beta emulators: reopen persistence, stale CAS, demo isolation, large UTF-8 snapshot, invalid scope. It deliberately deletes the emulator database only. Run results must be checked; this is not a physical-device migration test.
