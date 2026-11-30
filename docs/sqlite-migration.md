# SQLite migration gate (develop/v3)

This phase adds an isolated native SQLite snapshot store and a Storage-compatible JS adapter. Neither is wired into the live WebView. Current production and beta use the existing localStorage backend.

- Store exact JSON strings, including unknown fields and corrupt originals needed for recovery; no reinterpretation of money or dates.
- Copy real and demo namespaces separately, with all four recovery slots. Do not remove the legacy source.
- One SQLite transaction per compare-and-set; do not silently fall back to stale WebView data on failures.
- SQLite v1 is a snapshot store, not yet a normalized transactions database or encrypted storage. Native reads use bounded BLOB slices.
- Existing app-level backup/checkpoint operations remain multiple writes; make bulk replacement/reset atomic before enabling this backend.

Before activation: compile Android; add native instrumentation tests for large UTF-8 histories, process restart, migration, disk failure and contention; validate the real WebView bridge and failure UX; test isolated beta on device; verify exports and upgrades. Never install beta over production. An old build would read the retained pre-migration snapshot, so rollback needs an export/import plan, not a downgrade assumption.
