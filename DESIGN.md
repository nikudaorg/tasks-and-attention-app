# Design

The visual world follows NirvanaHQ, as the owner asked: a calm, light GTD workspace. Tokens live in `src/web/styles.css` under `:root`; this file records the decisions behind them.

## Shell

- A 248px sidebar in cool grey-blue (`--sidebar #e8edf3`) with navy ink. Built-in views first (Focus, Next, Waiting, Blocked, Done), then Lists, with History and Sign out pinned to the bottom.
- White work area, content capped at 880px.
- Below 760px the sidebar becomes an off-canvas drawer behind a menu button.

## Colour roles

Each state has one colour, used for its icon, pill and badge:

| Role | Token | Use |
|---|---|---|
| Primary / Next | `--blue #2a7ad5` | selection, primary buttons, focus rings, Next icon |
| Focus | `--gold #eaa514` | star, Focus badge |
| Waiting | `--amber-fill #f39c25`, `--amber #b96308` text, `--amber-tint` | waiting pills, due-for-review badge and band |
| Blocked | `--violet #6550c2`, `--violet-tint` | "After …" pills, blocked chips |
| Done | `--green-fill #34a55f` | checked circle, Done icon |
| Danger | `--red #c53030` | delete only |

The sidebar badges follow Nirvana's rule: only views that need attention get a filled badge (Focus in gold, Waiting in amber when reviews are due). Everything else shows a quiet count.

List colours come from eight named swatches (`.c-blue` … `.c-slate`). Each defines `--c` (dot), `--c-ink` (text) and `--c-tint` (pill fill).

## Type and density

- System UI stack, 14px base. Page titles are 22px/700, section heads 13px/700, field labels 12.5px/600 in `--ink-3`.
- Task rows are 38px tall with hairline separators (`--line`). Numerals use tabular figures (`.num`).

## Components

- **Row**: circle checkbox, star, title, then a meta cluster (notes mark, status pill, list pill). Waiting tasks that are due for review get inline "Still waiting" and "Not anymore" actions.
- **Inline editor (the signature move)**: clicking a row expands it in place into a bordered, softly shadowed card. It holds the title, notes, a State segmented control (Open / Waiting / Done), an amber waiting panel, a list select, blocker chips with a search picker, "Blocks" chips, and a "Then" field that adds a dependent next step. Text saves when you leave the field, and Escape closes the card.
- **Pills**: 20px tall and fully rounded. Tinted for passive state, filled for states that need attention.
- **History rows**: time, source pill (You / agent name / Restore), summary, change number. Details and "Restore to here" appear on demand, and a restore needs an inline confirmation.

## Motion

One authored moment: the editor card opens with a short rise and fade (`--ease`, 260ms). The toast slides in. Everything respects `prefers-reduced-motion`.
