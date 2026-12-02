# Local Android tools and financial PDF

The existing beta package keeps its identity and snapshot schema. No server, network permission, remote scheduler or new runtime dependency is introduced. Main and Kassa1 are outside this change.

## Reminders

Opt-in device preferences, disabled initially. Android 13+ requests notification permission only when enabling. An inexact daily local-time alarm reads the durable personal SQLite snapshot, never the demo scope or an unsaved WebView draft. The receiver reschedules after reboot, package replacement, clock and timezone changes. Android battery management may delay delivery.

The check covers unpaid expense plan occurrences today/tomorrow, tomorrow's recorded expenses and opted-in credit minimums due today/tomorrow. Plan completion includes explicit occurrence IDs and legacy records; weekend shifts and month-end clamping match the existing schedule. Named plans suppress duplicate credit minimums. Credit cards require the user to update their date/amount after payment, as in the forecast.

A single generic notification per local date contains no amounts or payment names and uses SECRET visibility. Alarm configuration is device-local and deliberately excluded from financial backups.

## Launcher widget

Two static actions open expense/income forms. No balance or history leaves the application. Existing app authentication runs before a quick action. Open drafts are preserved; demo mode cannot receive personal quick entries.

## PDF

More → Data offers month, quarter and year reports. Uses a validated persisted snapshot; unsaved financial state blocks generation. Future entries and internal transfers are excluded from income/expense. Current incomplete periods are explicitly dated and compared with the complete previous period. Capital tables use saved same-currency snapshots only; the application does not invent historical valuations.

Native generation uses the Android print framework with a separate JavaScript-disabled WebView and blocked network/file access. User selects Save as PDF. Web preview uses an isolated no-script frame and browser printing. All user labels are escaped. No automatic report generation or history changes.

## Verification

Node regression suite covers report dates, leap years, escaping, transfers, future entries, source immutability and 1k/10k/50k datasets. Chromium checks reminder controls, quick action draft preservation, native report handoff and web preview. Android instrumentation covers local time/DST scheduling, shifted month-boundary plans, completion and duplicate minimum suppression; the existing APK upgrade suite remains required.

Real-device acceptance still needed: Samsung launcher sizing, permission denial/re-enable, a delayed alarm under battery saving, actual reboot delivery, biometric widget entry, PDF save/cancel and reopening the saved PDF. CI emulator tests cannot establish physical-device battery behaviour.
