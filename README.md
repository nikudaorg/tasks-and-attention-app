<img src="assets/icon.svg" width="64" height="64" alt="">

# todo_app

A personal GTD-style task manager, inspired by NirvanaHQ but simpler. Self-hosted, single user, with an API for AI agents.

- **Next**: open tasks you can do now. Tasks planned for more than 24 hours ahead are in Scheduled instead. Finished tasks stay for 24 hours, crossed out at the bottom of their list.
- **Waiting**: tasks waiting on someone or something. Each has a review interval you type when you create it: `3`, `3d`, `2w` or `1m` (`↑`/`↓` step through common values). Set it in the Waiting page's quick add, or press `w` on any task. When the review comes due, the task shows up in Focus and the sidebar badge turns amber. "Still waiting" pushes the next review one interval ahead.
- **Blocked**: open tasks whose blockers (other tasks) aren't done yet. Blocking is a graph, so you can build sequences ("Then…" in the task editor) or depend on several tasks at once. Cycles are rejected. When finishing a task unblocks another, the freed task carries an "Unblocked" badge until you leave the first page you see it on.
- **Lists** (e.g. "Buy", "Calls"): group tasks by context. A list says nothing about order; each task in it keeps its own blockers. On every page except Done, a list's tasks are nested under its name. Drag a task onto another list (in the page, the sidebar, or the bar that appears while dragging) to move it; on touch, press and hold first.
- **Maybe**: things you may never do but want to keep in sight. You can type when to be reminded (`2w`, `fri`, `28.11`, `mar 1`) or leave it empty. When that day comes, the task is offered at the top of Next, in its own panel: **Do it**, **Back to Maybe** (with a new reminder or none), or **Archive**. Maybe tasks have no star or time slot; giving them one puts them in Next.
- **Archive**: things you decided not to do. They stop blocking other tasks.
- **Scheduled time**: give any task a time slot by typing it: `15:00`, `tomorrow 9:30 1h`, `fri 14-15:30`, `28.11 10:00 45m`, `nov 28 3pm`, `in 2h`, `now`. Times use `:`, dates use `.` (day.month), and a slot without a length lasts 30 minutes. In quick add, end the title with `@ <time>` (e.g. `Call the bank @ tomorrow 10:00`); on a task, press `d` or use the **When** field.
- **Scheduled**: tasks whose time is more than 24 hours away, soonest first. Each moves to Next by itself 24 hours before it starts. Blocked and waiting tasks stay on their own pages whatever their time.
- **Focus** (the home page): a highlighted card for whatever is scheduled right now, with time left, then **earlier** tasks whose time has passed (each asks “Did you do it?”, with Yes or Not yet to pick another time), the rest of **today**, waiting tasks **due for review**, and **starred** tasks. When nothing is running it says so and shows what's up next.
- **History**: every change from the UI or an agent, with a diff. "Restore to here" puts everything back as it was right after that change. The restore is recorded as a new change, so nothing is erased and you can undo the restore the same way. Agents can't see or use history.

## Keyboard shortcuts

Press `?` in the app for the full list.

| Keys | Action |
|---|---|
| `n` | New task |
| `g` then `f` / `n` / `w` / `b` / `s` / `m` / `d` / `a`, or `1`–`8` | Go to Focus / Next / Waiting / Blocked / Scheduled / Maybe / Done / Archive |
| `g` then `h` | Go to History |
| `Ctrl/⌘ Z` | Undo the last change. Press again to keep going back; each undo is recorded in History. |
| `j` `k` or `↓` `↑` | Move the selection |
| `Enter` / `o` | Open or close the selected task |
| `x` | Done (or reopen) |
| `c` | Done, and add the task that comes next (same list, linked to this one, in Next by default); opens it for editing, where you can pick another state |
| `s` | Star (Focus) |
| `d` | Schedule: jump to the When field |
| `w` | Mark waiting: opens the "Waiting for" field |
| `m` | Move to Maybe: opens the "Remind me" field (`Enter` on empty means no reminder) |
| `a` | Archive (or bring back) |
| `p` | Put in Next: decide to do it |
| `r` | Still waiting: push the next review one interval ahead |
| `b` | Add a blocker |
| `t` | Add a next step that waits for this task |
| `l` | Move to a list |
| `e` | Edit the title |
| `#` / `Delete` | Delete (asks to confirm) |
| `Esc` | Close the task, then clear the selection |
| `Ctrl/⌘ Enter` | Save and close, from inside a field |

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

Agents can list, read, create and edit tasks, mark them done or waiting, put them in Maybe or the Archive, record reviews, add next steps, and list or create lists. They cannot delete anything or touch history.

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

Tools: `list_tasks`, `get_task`, `create_task`, `update_task`, `complete_task`, `reopen_task`, `set_waiting`, `set_maybe`, `archive_task`, `mark_reviewed`, `add_next_step`, `list_lists`, `create_list`.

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
  -d '{"title": "Call the bank", "waiting": {"waitingFor": "Callback from support", "reviewEveryDays": 2}}'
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
