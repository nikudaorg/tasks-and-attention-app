# Design

The layout and component language follow NirvanaHQ, as the owner asked. The owner then asked for a black theme, so the app is dark only. Tokens live in `src/web/styles.css` under `:root`; this file records the decisions behind them.

## Shell

- A near-black base (`--bg #070708`) with neutral greys, not navy. The 248px sidebar sits one step lighter (`--sidebar #0e0e10`), and the selected nav item is tinted blue (`--sidebar-active`). Built-in views first (Focus, Next, Later, Waiting, Blocked, Scheduled, Maybe, Done, Archive), then Lists, with History and Sign out pinned to the bottom.
- Content capped at 880px. Elevation comes from lighter surfaces plus borders (`--surface`, `--surface-2`, `--surface-3`), because shadows barely show on black.
- Below 760px the sidebar becomes an off-canvas drawer behind a menu button.

## Colour roles

Each state has one colour, used for its icon, pill and badge:

| Role | Token | Use |
|---|---|---|
| Primary / Next | `--blue #4c9aff`; `--blue-button #2a6fcc` behind white text | selection, primary buttons, focus rings, Next icon (Scheduled's is `--blue-strong`) |
| Focus | `--gold #f2b632` | star, Focus badge |
| Waiting | `--amber-fill #e08a1e` (dark text on top), `--amber #f7ad55` text, `--amber-tint` | waiting pills, "Still waiting?" badge and band |
| Blocked | `--violet #ab9bff`, `--violet-tint` | "After …" pills, blocked chips |
| Maybe | `--teal #22b8b8` (dark text on top), `--teal-strong` text, `--teal-tint`, `--teal-line` | Maybe icon, reminder pills, the "From Maybe" panel in Next |
| Archive | `--ink-3` | Archive icon and archived titles: quiet, not struck through |
| Done | `--green-fill #2fa35b` | checked circle, Done icon |
| Danger | `--red #ff6b6b`, `--red-fill` | delete only |

Accents are brightened for contrast on black. Wherever a filled accent carries text, the fill is darker (blue buttons) or the text is dark (amber badges).

The sidebar badges follow Nirvana's rule: only views that need attention get a filled badge (Focus in gold, Waiting in amber when tasks ask whether they are still waiting). Everything else shows a quiet count.

List colours come from eight named swatches (`.c-blue` … `.c-slate`). Each defines `--c` (dot), `--c-ink` (light text) and `--c-tint` (a dark pill fill).

## Type and density

- System UI stack, 14px base. Page titles are 22px/700, section heads 13px/700, field labels 12.5px/600 in `--ink-3`.
- Task rows are at least 38px tall. Task names always wrap, never truncate: the check and star stay on the first line, and the pills move below the name when they don't fit beside it. Rows have hairline separators (`--line`). Numerals use tabular figures (`.num`).

## Components

- **Row**: circle checkbox, "done, then" arrow (completes the task and opens its follow-up), star, title, then a meta cluster (notes mark, status pill). List membership is never a tag on the task. Waiting tasks whose reminder has come ask "Still waiting?" with inline Yes and Not anymore.
- **Sublists**: everywhere but Done (and a list's own page), tasks in a list sit indented under the list's dot and name in its colour, after the section's loose tasks; lists keep the sidebar's order.
- **Dragging between lists**: the dragged title follows the pointer as a small card, the source row dims, and the place under the pointer gets a dashed blue outline. A tray at the bottom offers every list plus "No list", so lists with no tasks on the page, and phones, work too.
- **From Maybe**: a teal-bordered panel at the top of Next holding tasks whose reminder is due. Each asks "Want to do this now?" with Do it / Back to Maybe / Archive; Back to Maybe swaps in the typed reminder field.
- **Inline editor (the signature move)**: clicking a row expands it in place into a bordered, softly shadowed card. It holds the title, notes, a State segmented control (Open / Later / Waiting / Maybe / Done / Archived), an amber waiting panel or a teal reminder panel, a list select, blocker chips with a search picker, "Blocks" chips, and a "Then" field that adds a dependent next step. Text saves when you leave the field, and Escape closes the card.
- **Now card**: on Focus, a task whose slot is running becomes a card instead of a row: a deep blue panel (`#0c1828`) with a `--blue-line` border, a pulsing live dot and "Now · 14:00–15:00 · 20 min left", the title at 21px/700, and a 3px progress line along the bottom edge showing how much of the slot has passed. When nothing is running, a dashed strip says so and names what's up next. Elsewhere, a running task's row gets the same blue tint and a filled "Now · … left" pill; the sidebar's Focus badge turns blue with a live dot.
- **Recently finished**: in Next, tasks done in the last 24 hours stay at the bottom of their list, struck through with the green check. A sublist's count leaves them out.
- **Unblocked badge**: a small green-tinted pill on a task that finishing another one just freed. It shows on the first page the task is seen on and is gone after leaving it.
- **Schedule pills**: upcoming slots are blue-tinted ("15:00–15:30 · in 40 min"), past ones neutral grey, asking rather than judging ("Did you do it? · Yesterday 23:23" with Yes / Not yet). Never red, never "missed" or "overdue".
- **Typed fields**: every time is typed into the same plain text input (reminders, When, quick add), which reads a date, a date and time, or "in 3d", and echoes it back in words beside the field. Lengths of time ("1d") have their own short input. Anything unreadable turns the field red with a short example. No dropdowns with a hidden "custom" option.
- **Leaving**: clicking outside the open card closes it and saves what was typed, including a state being entered. The click still does what it landed on. The selection (blue tint) belongs to the keyboard, so any click elsewhere clears it; Escape closes the card but keeps the selection.
- **Board**: the page background with a faint dot grid that moves and scales with the board. Cards are `--surface-2` rectangles with a 10px radius, the list colour as a 3px inset stripe along the top, the check and title, then star, list, status and the start of the notes. Finished cards sink to `--surface` and their title is struck through. Open and × appear on hover or selection; × on an unfinished card turns the card into an inline "Take it off the board?" question. The selection is a 2px blue outline with a corner handle for resizing. Tools float in a bar at the top (select, move around, task, text, rectangle, diamond, ellipse, arrow, line, pen, eraser, put an existing task). Finding a task opens a search panel under the bar; the picked task's card then follows the pointer, as does a task dragged over the corner board: a lifted card with a dashed blue edge and a deep drop shadow, exactly where it will land, while its old card, if any, fades to 30%. Shapes are plain outlines in the ink colour with softly rounded rectangle corners, optionally tinted inside at 16%, with ink swatches (the list colours plus plain ink) while drawing or writing; zoom sits bottom left. While a task is dragged in a list, a 240×160 picture of the board waits in the top right corner and grows to nearly fill the screen, with a dashed blue edge, when the pointer is over it.
- **Pills**: 20px tall and fully rounded. Tinted for passive state, filled for states that need attention.
- **History rows**: time, source pill (You / agent name / Restore), summary, change number. Details and "Restore to here" appear on demand, and a restore needs an inline confirmation.

## Motion

One authored moment: the editor card opens with a short rise and fade (`--ease`, 260ms). The toast slides in. Everything respects `prefers-reduced-motion`.
