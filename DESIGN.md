# Design

The layout and component language follow NirvanaHQ, as the owner asked. The owner then asked for a black theme, so the app is dark only. Tokens live in `src/web/styles.css` under `:root`; this file records the decisions behind them.

## Shell

- A near-black base (`--bg #070708`) with neutral greys, not navy. The 248px sidebar sits one step lighter (`--sidebar #0e0e10`), and the selected nav item is tinted blue (`--sidebar-active`). Built-in views first (Focus, Next, Waiting, Blocked, Done), then Lists, with History and Sign out pinned to the bottom.
- Content capped at 880px. Elevation comes from lighter surfaces plus borders (`--surface`, `--surface-2`, `--surface-3`), because shadows barely show on black.
- Below 760px the sidebar becomes an off-canvas drawer behind a menu button.

## Colour roles

Each state has one colour, used for its icon, pill and badge:

| Role | Token | Use |
|---|---|---|
| Primary / Next | `--blue #4c9aff`; `--blue-button #2a6fcc` behind white text | selection, primary buttons, focus rings, Next icon |
| Focus | `--gold #f2b632` | star, Focus badge |
| Waiting | `--amber-fill #e08a1e` (dark text on top), `--amber #f7ad55` text, `--amber-tint` | waiting pills, due-for-review badge and band |
| Blocked | `--violet #ab9bff`, `--violet-tint` | "After …" pills, blocked chips |
| Done | `--green-fill #2fa35b` | checked circle, Done icon |
| Danger | `--red #ff6b6b`, `--red-fill` | delete only |

Accents are brightened for contrast on black. Wherever a filled accent carries text, the fill is darker (blue buttons) or the text is dark (amber badges).

The sidebar badges follow Nirvana's rule: only views that need attention get a filled badge (Focus in gold, Waiting in amber when reviews are due). Everything else shows a quiet count.

List colours come from eight named swatches (`.c-blue` … `.c-slate`). Each defines `--c` (dot), `--c-ink` (light text) and `--c-tint` (a dark pill fill).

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
