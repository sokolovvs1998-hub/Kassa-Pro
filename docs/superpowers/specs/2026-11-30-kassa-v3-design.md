# Kassa PRO 3.0 — foundation design

Status: owner approved direction; implementation staged on develop/v3.

## Intent
Personal-first financial management for two usage profiles (everyday and advanced), with a future commercial path. Optimize daily entry, clarity and trustworthy history before adding breadth.

## Constraints
- Do not modify Kassa1 or main during development.
- Keep package ru.kassapro.personal, permanent signing key and existing WebView origin/storage key for production upgrades.
- No real user records, secrets or backups in GitHub or Figma. Use synthetic test fixtures.
- Local-first; no compulsory account, network access or sync.
- Preserve all original transactions, dates, IDs, accounts, currencies, plans and unknown backup fields in future migrations. Never overwrite without verification and a rollback copy.
- Separate debug installation identity before distributing development APKs; do not install experimental builds over production.
- No stable release until automated financial and migration tests, device UI verification, and explicit release decision.

## Approaches
Continue monolith: quick but regression-prone. Full native rewrite: larger migration and iOS cost. Chosen: incremental modularization toward TypeScript/React while retaining the existing Android shell and safe data migration. Introduce dependencies only after baseline coverage. SQLite/encryption are later reviewed stages, not a blind storage replacement.

## Phase 1
1. Establish baseline tests against real legacy functions with synthetic data: historical balances, transfers, dated future transactions, monthly totals, credit math and forecast.
2. Fix verified correctness regressions only in develop/v3.
3. Create pure financial modules behind compatibility adapters; test equivalence before swapping UI.
4. Create editable Figma designs with two modes and accessible controls, using fictional values.
5. Introduce React/TypeScript UI in incremental slices, then versioned storage adapter and migration tests.
6. Test separate Android beta package; only then plan production upgrade.

Non-goals: payments integration, monetization, cloud sync, public launch, full rewrite in one release.