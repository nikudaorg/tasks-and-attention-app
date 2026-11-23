---
version: 1
slug: "src-web-app-tsx"
primary_target: "src/web/App.tsx"
related_targets: []
---

Scope: the whole app shell (sidebar, task lists, inline task editor, history view). Mode: Operate.

Audience/job: one owner triaging and finishing personal tasks at a desk; reviewing waiting items; undoing agent changes.

## Direction contract

THESIS: A NirvanaHQ-style GTD workspace where "why isn't this doable" is always visible. It refuses the flat checklist where waiting, blocked and ready tasks share one undifferentiated list.

OWN-WORLD: Nirvana's light shell. A cool grey-blue sidebar with navy text and count badges, a white work area, Nirvana blue (#2a7ad5) for selection and primary actions, a gold focus star, amber for waiting, violet for blocked, green for done. Rounded tag pills with tinted fills for lists. Circle checkboxes. Dense 36px rows. System UI sans.

STORY: The owner sees what can be done next, stars what matters today, notices waiting items due for review and nudges them, chains tasks into sequences, and rolls back anything an agent got wrong.

FIRST VIEWPORT: A 248px sidebar on the left with Focus, Next, Waiting, Blocked and Done (with counts), then the Lists section, then History. On the right, a title bar with the view name and a quick-add input under it, then task rows. Clicking a row expands it in place into Nirvana's inline editor card (the signature move): title, notes, state switcher, list pill, blocked-by chips and "add next step".

FORM: seed: none (pinned). "take visual design from nirvana"

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
