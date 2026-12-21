# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
One person (the owner) managing their own commitments, plus the AI agents they connect to it. The owner captures, sorts and finishes tasks during the workday. Agents create tasks, edit them and mark them done on the owner's behalf.

## Product Purpose
A personal task manager inspired by GTD and NirvanaHQ, but simpler. It keeps four kinds of "not now" explicit and separate:
- tasks waiting on something outside (with recurring reminders so they don't rot),
- tasks blocked by other tasks (sequences),
- tasks planned for a time further than a day ahead,
- plain open tasks ready to do next.
Success: nothing waiting gets forgotten, the Next list only shows tasks that can actually be done, and agents can work the list safely because every change can be rolled back.

## Positioning
Blocking is a graph edge between tasks, not a project container. Functional lists (e.g. "Buy") group tasks by context without implying order, so two tasks in the same list can each be blocked by different things. Every change, from the UI or from an agent, goes into one global history. Restoring an earlier moment adds a new change instead of erasing anything.

## Operating Context
Self-hosted single-user Node server with SQLite, protected by one API token. The browser UI is used at a desk. Agents connect over MCP (streamable HTTP) or plain REST using the same token. History and restore are UI-only and not exposed to agents.

## Capabilities and Constraints
- Task states: open, later (to be done, not now), waiting (with a first reminder and an interval until the next ones), maybe (undecided, with an optional reminder), done, archived (decided against).
- Every time in the future is a date or a datetime, typed in one format everywhere. A date means 8:00 in the owner's time zone. Intervals between waiting reminders are the only relative times stored.
- A due reminder offers the maybe task in Next; the owner does it, puts it back, or archives it.
- Tasks can be scheduled to a time slot or a whole day; Focus leads with what is happening now. An open task whose slot is more than 24 hours away is in Scheduled, not Next (derived, never stored).
- Blocked is derived: an open task with any blocker that is neither done nor archived. Cycles are rejected.
- Functional lists: a task belongs to at most one list, and is shown nested under it.
- Focus: a star that pins a task to the Focus view, as in Nirvana.
- Board: one endless canvas holding task cards (at most one per task), free text, shapes and pen drawings. Existing tasks are found by title or notes and placed with a click, or dropped from any list view onto the board in the corner, landing exactly where their shadow showed. Copy and paste work on any selection; a pasted card copies its task only when the task is still on the board. Cards of finished tasks stay, crossed out, until taken off. Taking an unfinished task off asks first; taking a card off never touches the task. The view is kept per device.
- History: every mutation is recorded with its source (ui, agent, restore). Restoring to a point appends a new change.
- Undecided: due dates, recurring tasks, multiple users. Not in v1.

## Brand Commitments
Visual design follows NirvanaHQ (named by the owner). UI copy is English.

## Product Principles
1. Next shows only what can be done now. Anything waiting, blocked or planned for more than a day ahead lives elsewhere and says why.
2. Waiting is never fire-and-forget. Every waiting task has a next reminder.
3. Agents are first-class but can always be undone.
4. History is append-only.
