<p align="center">
  <img src="build/appicon.png?v=3" width="112" alt="Jockey logo: a jockey helmet" />
</p>

<h1 align="center">Jockey</h1>

<p align="center"><b>Your Claude Code agents, off to the races.</b><br />
One task, one git worktree, one pipeline, while you sip your coffee. ☕</p>

---

## 🐎 The ride

```
Task · Plan → Implement ─→ Review → Test → Push → Copilot
                 ↘ Discuss ──↗   ↑___ fails send you back to Implement or Discuss ___|   ↘ Explain
```

- **Task** is the first step of every task, built in: the task itself (its GitHub issue with comments and images, and your instructions), so there is no need to open GitHub. The **Issue** (or **Task**) button of the right panel opens it; the **PR** button opens the latest Copilot step.
- **Implement** codes on its own and kicks off **Review** by itself. **Discuss** is a conversation: Claude reads the task and waits for your questions, changes code only when you ask, and sums up the talk in `DISCUSS-n.md`. After a passed Copilot, a Discuss that changes no code keeps the task green.
- Review happy? Go to **Test**. Not happy? Edit by hand and **Rerun** the review. **Test** writes and runs the tests; pony-core's regression tests are the internal **regtests** skill (Settings → Context → Skills), which you run yourself when you want.
- **Test** fails? Back to **Implement** or **Discuss**. Nothing is committed before **Push**.
- **Push** asks you for the PR's type, scope and title in a small form, writes `PUSH.md`, then Claude commits, pushes and opens a **draft** PR with it (or updates the one the branch has): Jockey only notices the commit and the PR, it does none of it. **Copilot** (built in) then reviews the PR and Jockey tracks CI: it writes no report, only `FEEDBACK-n.md`, Copilot's review and the CI result, for the steps that fix them. **Explain** is manual (offered after Copilot) and writes `EXPLAIN-n.md`: the whole change explained, as clearly as possible (every repository, for sister tasks), with analogies and diagrams. Its **Key ideas** come first, the few design ideas the change is built on, why each, and where it lives; then the files, each folded to its status and the ideas it implements until you open it (or **Open all files**). The **PR** tab (next to the artifact and Changes) shows the review and the checks, asks Copilot for a new review, reruns one check or all of them, and lists every unresolved review comment (anyone's) to fix in one Implement step. Implement fixes only the comments worth fixing; the ones it finds wrong or unnecessary are tagged **rejected** there, for you to resolve. Select text in a diff or in a report, across lines if you like: a small toolbar under it offers **Explain** (a card with an optional question; Claude only reads, as a side question that saves nothing and changes nothing) or **Comment** (a card for a comment). Nothing opens until you choose. A comment goes straight to the task's **Queue** (a tab next to TODOs), with the messages other tasks send it: each item has the todo buttons (▶ starts Implement on it, mark it urgent, delete it), and an urgent item turns the tab red until it is started (an urgent todo does the same to TODOs). A small chip under the popups lists the comments written there with the same buttons; nothing asks before the popups close. The task header says when the branch falls behind its base, with a **Rebase** button. **Mark ready** when you are. Once the PR is merged, its badge follows it to the project's `qa` branch and then `master` or `main`, as they get the merge commit.

Every step is a real `claude` session in its own terminal: watch it, answer it, or take it over in Zed.

## 🖼️ A look

<p align="center"><img src="docs/screenshots/board.png" alt="The board: tasks and sisters on the left, the Claude Code session in the middle, the steps and their report on the right" /></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/changes.png" alt="The changes of a step in a floating popup, a card per file" /><br /><sub><b>Changes</b>: a step's diff, file by file, with the report one click away.</sub></td>
    <td width="50%"><img src="docs/screenshots/new-task.png" alt="The New task popup searching the open GitHub issues" /><br /><sub><b>New task</b>: search the open issues of the project, or just describe the task.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/search.png" alt="Search: every task, grouped by project" /><br /><sub><b>Search</b> (⌘F): every task in every project, open ones first.</sub></td>
    <td width="50%"><img src="docs/screenshots/settings.png" alt="Settings, on the Agents page" /><br /><sub><b>Settings</b>: agents, projects, context, themes and shortcuts.</sub></td>
  </tr>
</table>

<sub>Screenshots of the app's browser mock, with sample tasks.</sub>

## 🚀 Saddle up

You need Go, Node 20+, `git`, `gh` (logged in), `claude`, `zed`, `curl`, and on Linux `webkit2gtk-4.1`.

```sh
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.0
make dev     # the app, with hot reload
make build   # build/bin/jockey
make ui      # just the UI in a browser, on mock data
make test    # Go tests, with a fake claude, and the UI's
```

> 🐴 **Working on Jockey with Jockey?** `make dev` restarts on any new `.go` file, including in a task's
> worktree, which kills the running step. Use `make build && ./build/bin/jockey`, or move the
> project's worktrees out of the repo (Settings → Projects → Worktrees folder, e.g. `../jockey.worktrees`).

## 🧭 Good to know

- **Agents** live in `~/.jockey/agents.toml` (Settings → Agents) and are all yours to change: what they read and write, and what git they do, is in their instructions; boxes set what Jockey does around them (Revert, Rerun, sister tasks, **Sees all changes** for the agents whose Changes are the whole work, sister tasks included, like Copilot and Explain). The first one starts every task. Only **Copilot** is built in: Jockey runs it, since it works with GitHub. An agent's instructions only say what is special to it: what every agent shares goes in each step's system prompt, as short modules editable in Settings → Context → Prompts (how a step works, writing, code changes, diagrams, sister tasks, review comments), followed by the context and Rules of Settings → Context. The guidance of the PR view's fix steps (the Copilot step's view, opened from the PR tab) is there too. **Preview full context** on an agent shows everything a step gets: the system prompt, the repository's CLAUDE.md and the command (your own `~/.claude/CLAUDE.md` is excluded from agent sessions).
- **Prompts:** every other text Jockey gives agents (the step block, the shared rules, TASK.md, each command's wrapper…) lives in `~/.jockey/prompts.toml` (Settings → Context → Prompts), with the internal **skills** (Settings → Context → Skills, e.g. `regtests`, which Jockey ships as `/jockey:<skill>`). Both files start from the repository's `defaults/`, in the same format: `make defaults-diff` shows what yours change. An agent field or prompt that differs from the default shows a button to reset it (to work on Jockey itself, copy your files over `defaults/`).
- **One repo for all issues?** Set it as the **Issues repository** in Settings → Projects and tick *Issues come from …* on each project: New task lists your issues from there, and each project's PR closes them there (`Closes owner/repo#123`).
- **The issue** is copied, comments included, to `ISSUE.md` when the task is created and before each run of the first agent (or with **Issue** in the task header).
- **Run files** (TASK.md, ISSUE.md, PLAN-n.md, REVIEW-n.md…) live in `~/.jockey/runs/<project>/<task>/`, one click from the Steps panel, with Jockey's own record of the task (`.jockey-task.json`: its steps and state). The rest of `~/.jockey` is settings (`config.toml` with your shortcuts under `[keymap]`, `agents.toml`, `prompts.toml`, `context/`), what Jockey generates for Claude Code (`plugin/`: one command per agent; `hooks.json`, `endpoint`), the sockets of running steps (`sessions/`), what they did while Jockey was closed (`spool/`, emptied at start) and UI state (`state.json`).
- **Diagrams:** agents draw them with the [archify](https://github.com/tt-a1i/archify) skill (install it in `~/.claude/skills`): Plan draws the current flow and the new one, to compare at a glance. Push attaches the three plan diagrams to the PR description as images with the [archify-pr](https://github.com/tt-a1i/archify) skill (also in `~/.claude/skills`, with archify 3.3 or later). They appear inside the artifact; **Open full size** lists every diagram of the task. Without archify, agents fall back to mermaid.
- **Several repos?** The task that started the work (the **big sister**, crowned in the left panel) plans the whole of it, in numbered steps. A task that needs another repository, or a follow-up PR, writes a **message**: a file in its run folder's `messages` folder, with `to: <repository>` (and `step: <n>` when the work has several steps) in its front matter, shown as a card in the chat. **Create the … task and queue it** creates the **sister task** (same issue, its own worktree, plan and PR, its step of the work at the start of its name, shown only when the work has two steps or more) with the message in its **Queue**; once it exists, the card just queues the message there. Any sister writes to any other the same way, and creates one in any repository at any step; nothing starts until you start it from a Queue. A done sister task can be set **Inactive** (greyed in the left panel); only the big sister has **Archive**, which archives the whole family at once (Restore brings it back together).
- **Highlight** a task or a step with the star that shows when you hover it: a task gets a filled star before its title (a big sister's crown fills instead), a step a star before its name, in the text colour. Click the star (or the crown) again to take the highlight away. Archiving a task clears its highlight.
- **Edits outside the worktree** by mistake are spotted: Next step warns before any step that commits.
- **Skip a step:** its ✓ and ✕ buttons in the Steps panel end it at once as succeeded or failed (Jockey doesn't commit for it), and the task moves on from there.
- **Quitting Jockey** keeps working steps alive: the next Jockey reattaches them, and catches up on what they did while it was closed.
- **Todos:** each task has its own todo list (the **Todos** tab under the steps), and **Others** holds what belongs to no task. A todo's ▶ starts Implement on its task, with the todo as guidance (Settings → Context → Prompts → Todo). The Rollout agent's todos start with their number ("1 · Deploy…"), and are read again from its latest report whenever you select the task, if they changed there (edited by hand or by its session after the step ended; a Rollout todo you deleted stays deleted until then). A family of sister tasks shares one list, the big sister's. The list icon in the top bar (or Alt+T) opens every list in a pop-up, with the todos of archived tasks under **Archived**.
- **Shortcuts:** Alt+E and Alt+A hide the side panels, Alt+T opens the todos, Esc closes pop-ups.

## 🗺️ Where things are

```
main.go, app.go      Wails entry
internal/app         tasks, steps, hooks, commit, push
internal/runner      one PTY per step  ·  holder keeps it alive across restarts
internal/github      PRs, CI checks, Copilot reviews, issues
internal/…           store (a JSON file per task), settings, gitops, hooks, artifacts, zed
frontend/            Vue 3 + xterm.js + mermaid; archify pages in a sandboxed iframe
```

Design notes: `Agentflow implementation plan.md`.
