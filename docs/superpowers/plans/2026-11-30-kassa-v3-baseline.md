# Kassa PRO 3.0 baseline Implementation Plan

> For agentic workers: use superpowers:executing-plans or subagent-driven-development; each step needs evidence.

Goal: establish a regression gate and isolate the first finance correctness fix.
Architecture: use a Node standard-library test harness extracting named functions from index.html with an injected DB and clock; no real user data. Next phase replaces this temporary extraction with pure TypeScript modules.
Tech stack: existing JavaScript/WebView; Node 22 test runner.
Spec: docs/superpowers/specs/2026-11-30-kassa-v3-design.md

## Global constraints
Only develop/v3; no release, no actual backups in fixtures, preserve production identifiers and financial records.
## Review focus
Future dates; December/January boundary; internal transfers; direct expenses from savings; interest-free loans; unknown/corrupt backup fields (future migration phase).

### Task 1 — regression harness
- [ ] Create tests/legacy-finance.test.cjs using node:test and node:assert; load index.html and isolate the finance functions. Freeze current date at 2026-11-30.
- [ ] Assert current and prior month balances, exclusion of future entries, transfers preserving total, month counts, interest-free and interest-bearing loan calculation.
- [ ] Run node --test tests/legacy-finance.test.cjs; document baseline and any failure.
### Task 2 — fix transfer savings metric
- [ ] Add failing test that an internal move contributes 0 to annual savings, just as putOf does; use actual annual aggregation logic.
- [ ] Extract an annual savings contribution helper or use putOf([t]); verify no transfer affects savings chart.
- [ ] Run all baseline tests; commit only to develop/v3.
### Task 3 — CI regression gate
- [ ] Add .github/workflows/finance-tests.yml with Node 22 and node --test for develop/v3 pushes and PRs; no APK publication.
- [ ] Confirm committed files and record local execution limitations. CI completion separately verified.
