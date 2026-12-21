<img src="assets/icon.svg" width="64" height="64" alt="">

# todo_app

A personal GTD-style task manager, inspired by NirvanaHQ but simpler. Self-hosted, single user, with an API for AI agents.

- **Next**: open tasks you can do now. Tasks planned for more than 24 hours ahead are in Scheduled instead. Finished tasks stay for 24 hours, crossed out at the bottom of their list.
- **Later**: things you will do, but not now. They stay there until you move them to Next (or star or schedule them).
- **Waiting**: tasks out of your hands. Each has two reminders. **Remind me** is when it first asks whether you are still waiting; it is a time like any other (below), `in 1d` unless you type something else. **Then again** is how long until it asks again each time you answer yes: `30min`, `2h`, `1d`, `2w` or `1m` (months), one day by default (`↑`/`↓` step through common values). When a reminder comes, the task shows up in Focus and the sidebar badge turns amber. Set both in the Waiting page's quick add, or press `w` on any task.
- **Blocked**: open tasks whose blockers (other tasks) aren't done yet. Blocking is a graph, so you can build sequences ("Then…" in the task editor) or depend on several tasks at once. Cycles are rejected. When finishing a task unblocks another, the freed task carries an "Unblocked" badge until you leave the first page you see it on.
- **Lists** (e.g. "Buy", "Calls"): group tasks by context. A list says nothing about order; each task in it keeps its own blockers. On every page except Done, a list's tasks are nested under its name. Drag a task onto another list (in the page, the sidebar, or the bar that appears while dragging) to move it; on touch, press and hold first.
- **Maybe**: things you may never do but want to keep in sight. You can type when to be reminded, or leave it empty. When that time comes, the task is offered at the top of Next, in its own panel: **Do it**, **Back to Maybe** (with a new reminder or none), or **Archive**. Maybe and Later tasks have no star or time; giving them one puts them in Next.
- **Archive**: things you decided not to do. They stop blocking other tasks.
- **Times**: every time in the future is typed the same way, and is always a date or a date and time. A date (`fri`, `28.11`, `nov 28`, `tomorrow`) means 8:00 that day. A date and time is `fri 15:00`, `28.11 10:00`, or `15:00` for the next one. How far ahead is `in 7 min`, `in 7h`, `in 7d`, `in 7w` or `in 7m` (months), with or without "in": minutes and hours give an exact time, longer ones a date. Times use `:`, dates use `.` (day.month). "8:00" and "that day" follow the time zone of the browser you last used; before the first visit, the server's.
- **Scheduling**: plan a task for a whole day, or for a slot by adding a time. A slot lasts 30 minutes unless you add a length or an end: `tomorrow 9:30 1h`, `28.11 10:00 45min`, `fri 14-15:30`. In quick add, end the title with `@ <time>` (e.g. `Call the bank @ tomorrow 10:00`); on a task, press `d` or use the **When** field.
- **Scheduled**: tasks whose time is more than 24 hours away, soonest first. Each moves to Next by itself 24 hours before it starts. Blocked and waiting tasks stay on their own pages whatever their time.
- **Focus** (the home page): a highlighted card for whatever is scheduled right now, with time left, then **earlier** tasks whose time has passed (each asks “Did you do it?”, with Yes or Not yet to pick another time), tasks planned for **today** at no particular time, the rest of today, waiting tasks that ask whether you are **still waiting**, and **starred** tasks. When nothing is running it says so and shows what's up next.
- **Board**: an endless canvas, like Excalidraw, where tasks are rectangles you place, move and resize, next to your own text, shapes (rectangle, diamond, ellipse, arrow, line) and pen drawings. `Ctrl/⌘ C`, `X` and `V` copy, cut and paste what is selected, where the pointer is: pasting a task that is still on the board makes a copy of the task, while cut and paste just moves it. Text copied from elsewhere is pasted as text. A finished task stays on the board crossed out; take it off with its `×`, or take them all off with **Remove all finished**. Taking off an unfinished task asks first. Only the card goes; the task stays in its lists. Add tasks right on the board (double-click, or `n`): they go where **New tasks go to** says (Next, Focus, Later or Maybe, and a list), and `@ <time>` schedules them as in quick add. To put an existing task on the board, press `f` (or `/`, or the last button in the toolbar), find it by its title or notes, and the task follows the pointer until you click where it goes (`Enter` puts it down where it is, `Esc` cancels). Picking a task that is already on the board moves it. While you drag a task in any list, a small board shows up in the top right corner; move onto it and it grows to almost the whole screen, with the task drawn where it will land, so you can drop it exactly where you want it. Move back off it and it shrinks again. The board's view (where you are and how close) is kept per device, so it survives a reload. Board changes are in History and can be undone like any other.
- **History**: every change from the UI or an agent, with a diff. "Restore to here" puts everything back as it was right after that change. The restore is recorded as a new change, so nothing is erased and you can undo the restore the same way. Agents can't see or use history.

## Keyboard shortcuts

Press `?` in the app for the full list. With the mouse, clicking outside an open task closes it and saves what you typed.

| Keys | Action |
|---|---|
| `n` | New task |
| `g` then `f` / `n` / `l` / `w` / `b` / `s` / `m` / `d` / `a`, or `1`–`9` | Go to Focus / Next / Later / Waiting / Blocked / Scheduled / Maybe / Done / Archive |
| `g` then `o`, or `0` | Go to the Board |
| `g` then `h` | Go to History |
| `Ctrl/⌘ Z` | Undo the last change. Press again to keep going back; each undo is recorded in History. |
| `j` `k` or `↓` `↑` | Move the selection. It is the keyboard's cursor: the keys below act on the selected task. Clicking elsewhere clears it. |
| `Enter` / `o` | Open or close the selected task |
| `x` | Done (or reopen) |
| `c` | Done, and add the task that comes next (same list, linked to this one, in Next by default); opens it for editing, where you can pick another state |
| `s` | Star (Focus) |
| `d` | Schedule: jump to the When field |
| `z` | Move to Later |
| `w` | Mark waiting: opens the "Remind me" field (`Enter` takes the defaults) |
| `m` | Move to Maybe: opens the "Remind me" field (`Enter` on empty means no reminder) |
| `a` | Archive (or bring back) |
| `p` | Put in Next |
| `r` | Still waiting: ask again one interval from now |
| `b` | Add a blocker |
| `t` | Add a next step that waits for this task |
| `l` | Move to a list |
| `e` | Edit the title |
| `#` / `Delete` | Delete (asks to confirm) |
| `Esc` | Close the task, then clear the selection |
| `Ctrl/⌘ Enter` | Save and close, from inside a field |

On the Board, `v` selects and moves, `h` (or holding Space, or scrolling) moves around, `n` adds a task where the pointer is, `t` writes text, `r` / `d` / `o` / `a` / `l` draw a rectangle / diamond / ellipse / arrow / line (Shift keeps boxes square and lines at 45° steps; a click without a drag makes a box of a usual size), `p` draws freehand, `e` erases drawings, shapes and text, `Enter` opens the selected task, `x` marks the selected tasks done, `Delete` takes the selection off the board, `Ctrl/⌘ A` selects everything, `Shift 1` shows everything and `Ctrl/⌘` + scroll (or a pinch) zooms. Drag on empty space to select several things; on touch, one finger moves the board and two zoom it.

Shortcuts pause while you type in a field. The keymap lives in `src/web/shortcuts.ts`, and both the key handler and the `?` overlay read it.

## Run it

Requires Node 24+ (uses the built-in `node:sqlite` and native TypeScript) and pnpm.

```sh
pnpm install
cp .env.example .env        # then set API_TOKEN to a long random string
pnpm build                  # builds the web UI into dist/
pnpm start                  # http://localhost:4400
```

Sign in to the web UI with the `API_TOKEN` value.

To serve the app under a path prefix (for example behind a reverse proxy at `/some/prefix/`), build with `pnpm build --base /some/prefix/` and have the proxy strip the prefix before passing requests to the server.

For development, `pnpm dev` runs the server with `--watch` plus the Vite dev server (http://localhost:5173, proxied to the API).

`pnpm test` runs the domain tests; `pnpm typecheck` runs TypeScript.

Data lives in one SQLite file (`DATABASE_PATH`, default `./data/todo.db`). Back that file up and you have everything, history included.

## Connect AI agents

Every request needs `Authorization: Bearer <API_TOKEN>`. Send `X-Agent-Name: <name>` too, so History shows which agent made each change.

Agents can list, read, create and edit tasks, mark them done or waiting, put them in Later, Maybe or the Archive, answer that a task is still waiting, add next steps, and list or create lists. They cannot delete anything or touch history.

### MCP (streamable HTTP)

Endpoint: `http://localhost:4400/mcp`

Claude Code:

```sh
claude mcp add --transport http todo http://localhost:4400/mcp \
  --header "Authorization: Bearer $API_TOKEN" \
  --header "X-Agent-Name: claude-code"
```

Generic MCP client config:

```json
{
  "mcpServers": {
    "todo": {
      "type": "http",
      "url": "http://localhost:4400/mcp",
      "headers": { "Authorization": "Bearer <API_TOKEN>", "X-Agent-Name": "my-agent" }
    }
  }
}
```

Tools: `list_tasks`, `get_task`, `create_task`, `update_task`, `complete_task`, `reopen_task`, `set_waiting`, `set_later`, `set_maybe`, `archive_task`, `mark_reviewed`, `add_next_step`, `list_lists`, `create_list`.

### ChatGPT

ChatGPT connects to remote MCP servers over HTTPS only, and its custom-server auth options are OAuth or "No authentication". It can't send a static `Authorization` header. So expose a separate, unguessable URL on your reverse proxy whose location adds the header itself. The secret path then acts as the credential. With nginx:

```nginx
location = /<secret-path>/mcp {
    proxy_pass http://127.0.0.1:4400/mcp;
    proxy_set_header Authorization "Bearer <API_TOKEN>";
    proxy_set_header X-Agent-Name "chatgpt";
    proxy_http_version 1.1;
    proxy_buffering off;
}
```

Then in ChatGPT: **Plugins** → **+** → **Add custom MCP server**. Enter a name and the full `https://…/<secret-path>/mcp` URL, choose **No authentication**, tick **I understand and want to continue**, then **Create as a plugin** and install it. In a chat, type `@` and pick the plugin. ChatGPT asks you to confirm write actions; read-only tools (`list_tasks`, `get_task`, `list_lists`) are marked as such.

### REST

`GET /api` describes every operation with its JSON Schema. Call one with `POST /api/<operation>` and the input as the JSON body:

```sh
curl -X POST http://localhost:4400/api/create_task \
  -H "Authorization: Bearer $API_TOKEN" -H "X-Agent-Name: my-script" \
  -H "Content-Type: application/json" \
  -d '{"title": "Call the bank", "waiting": {"remindAt": "2026-11-28", "again": "2d"}}'
```

Responses are `{"result": ...}` on success and `{"error": "..."}` with status 400 or 404 on failure.

## Code layout

```
src/
  config/   environment parsing (the only place that reads process.env)
  domain/   Zod schemas, derived status, cycle check, history rewind (pure)
  store/    SQLite; the only write path, which records every change atomically
  service/  every state transition, shared by all transports
  api/      tRPC router (web UI), REST + MCP (agents) generated from one operation table
  web/      React UI
  server.ts entry point
```
