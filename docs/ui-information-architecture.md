# Information architecture refresh

More is a directory, not another dashboard. Group tools by money/planning, data, and app settings. No amounts in the directory. Separate settings pages have back navigation. Each legacy tool opens a focused workspace. Simple mode hides advanced shortcuts, not data. Help is searchable and links to real sections. Next: planning workspace grouping, analytics overview/detail, visual hierarchy, accessible touch targets and larger font. No changes to stable or Kassa1.

## Planning workspace
Overview shows calendar, nearest payments and optional credit overview. Separate forecast, goals, subscriptions and credit pages preserve the saved order within each section. Explicit navigation opens tools with automatic visibility even when no records exist; widgets switched off are respected. This does not change calculation, account data or saved transactions.

## Web safe area and user manual
Browser and Android use a scroll container and a separate bottom navigation row. On web the container follows dynamic/visual viewport height; the bottom bar reserves its own height and safe-area space. Browser regression tests check layout on every tab at three viewport heights. The in-app guide has 45 questions with topic filters, search and direct links. Actual iPhone in-app browser still needs device verification.

## Context help and widget customization
Widget visibility and ordering share a local modal opened from Home or Plans. More offers only shortcuts to the same modal. The UI has two-state switches; existing automatic defaults are retained internally until an explicit choice, and reset restores defaults. Planning reorder operates within the selected group. Context help uses a small question-mark action, a short explanation, worked example and a link into searchable full FAQ. No data migration is needed.

## Daily workflow polish
Home prioritizes two financial insights (warnings first), expandable additional hints, compact budget utilization and directly editable recent transactions. Transaction form keeps amount/type/account/category visible, with optional date/note/currency controls and a live summary. The edit uses a draft database and commits before closing; on failure the form stays open. Editing retains the originating screen and original record extension fields. No silent default account change.

## Drag reorder
Widget settings use pointer-driven reorder on a grip, with a floating preview and scrolling near the edge. A tap on the grip offers a position selector; keyboard arrows are also supported. Reordering a planning group changes only its existing slots. Cancelled gestures restore the prior order. Widget visibility is unchanged.

## Compact widgets and favorites
Home cards can be collapsed individually with per-mode persisted preferences. The cash allocation separates current available cash, obligations, reserve and uncovered shortage, without adding future income. Favorite templates are pinnable, support income and expense, and prefill a transaction without writing until confirmation. Existing templates default to expense and unpinned.

## Studio visual edition
One visual system across the app: Kassa brand mark, screen-specific headings, a high-contrast portfolio hero, a quick privacy control, segmented flow tiles, unified spacing and surfaces, grouped ledger rows, planning/More directory, capital and analytics panels, redesigned sheets and navigation. All existing palettes are retained, Premium gets refreshed light/dark colors. No new storage keys or calculation changes. The CI captures actual mobile screens for visual review. Physical device review remains necessary.

## Studio analytics polish
Annual flow chart is above the detailed month list; both annual charts use native keyboard-operable buttons, three-letter month labels and hide zero-value bars. Year categories show exact recorded totals with proportional share bars. Larger fonts retain wrapping and readable category values. Existing ledger calculations and storage keys are untouched. Browser tests cover drilldown and preservation of transactions.
