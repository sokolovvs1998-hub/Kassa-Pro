# Premium finance UI — implementation plan
> Use test-driven development; work on develop/v3 only.

Goal: deliver consistent light/dark palette and customizable dashboard without replacing financial storage.
Spec: docs/superpowers/specs/2026-11-30-premium-finance-ui.md.
Architecture: semantic theme values in existing palette mechanism; independent widget order normalization in finance core; existing DOM adapters keep every navigation action. Later React/TypeScript migration remains a separate slice.
## Tasks
- [x] Record design specification.
- [ ] Create Figma semantic tokens and editable light/dark specimens. If plan permits only one mode, use distinct dark tokens.
- [ ] Add normalizeWidgetOrder(saved, simple) tests: defaults, unknown IDs, duplicates, partial order, immutability.
- [ ] Implement widget order and settings controls, retain existing show/hide settings and historical visibility.
- [ ] Add premium palette without overriding users' explicit alternate palettes; default for new installs.
- [ ] Verify existing tests, syntax, inspect both design specimens. Do not claim Android verification until beta runs.
## Review focus
Long amounts, dark contrast, keyboard and screen-reader labels, preserved widget visibility, no changes to financial history, no stable APK publication.
