# Changelog

All notable changes to this project are documented here.

---

## 0.18.0 — 2026-12-18

### Highlights

- **A mistyped or unknown option now prints the command's usage right after the error.** Pass `--plain` to `jira issue view` and you see the valid options, such as `--comments`, instead of a bare error. ([4d154c8](https://github.com/kud/jira-cli/commit/4d154c810fa83be38ae834456a2a2c5dc732e56a))

---

## 0.17.0 — 2026-12-09

### Highlights

- **Reply to a comment in its thread with `jira issue comment add ACME-123 --reply-to <commentId>`.** Mentions work in replies, and a non-numeric id is rejected before anything is sent. ([15bf0c7](https://github.com/kud/jira-cli/commit/15bf0c76831cce8e42a64199ad28b91e4d0a1e05))
- **Threaded replies rely on an undocumented Jira field (`parentId`)** that works on the site we tried but is not a stable contract. If Jira rejects a reply, you see its own error. ([15bf0c7](https://github.com/kud/jira-cli/commit/15bf0c76831cce8e42a64199ad28b91e4d0a1e05))
- **`comment list` and `issue view --comments` show `↳ reply to <id>`** when Jira reports a parent; the field is undocumented, so it may be missing. The TUI has no reply action yet. ([15bf0c7](https://github.com/kud/jira-cli/commit/15bf0c76831cce8e42a64199ad28b91e4d0a1e05))

### Fixes

- **`issue view` and `comment list` print mentions as `@Ada Lovelace` again, not `@[accountId]`.** `--json` output is unchanged. ([15bf0c7](https://github.com/kud/jira-cli/commit/15bf0c76831cce8e42a64199ad28b91e4d0a1e05))

---

## 0.16.2 — 2026-12-09

### Highlights

- **Write `@[Ada Lovelace]` or `@[ada@example.com]` in any Markdown text and Jira notifies that person.** It works in issue bodies, descriptions, comments, worklog notes and the TUI comment box. ([2e8ac17](https://github.com/kud/jira-cli/commit/2e8ac176945d65f1115385c0c8df79fbec219c81))
- **An ambiguous or unknown mention stops the command before anything is sent**, listing the candidates with their `@[accountId]`. Bare `@word`, emails, `@scope/package` names and code stay plain text. ([2e8ac17](https://github.com/kud/jira-cli/commit/2e8ac176945d65f1115385c0c8df79fbec219c81))
- **`comment list` and `issue view` now print mentions as `@[accountId]`**, so a comment you copy back into a new write keeps its mentions. `--help` and a new README "Writing Markdown" section cover the syntax. ([2e8ac17](https://github.com/kud/jira-cli/commit/2e8ac176945d65f1115385c0c8df79fbec219c81))

---

## 0.16.1 — 2026-12-09

### Fixes

- **Markdown tables now arrive in Jira as real tables, not literal pipes.** The header row, bold, code and links inside cells are kept, and it applies to issue bodies, comments, worklogs and the TUI comment box. ([bc99cb5](https://github.com/kud/jira-cli/commit/bc99cb5153549ab672b0914f587b1f12bc99821a))

---

## 0.16.0 — 2026-11-30

### Highlights

- **Send large request bodies to `jira api` from a file or stdin.** The new `--input <file>` option (use `-` for stdin) covers bodies too big for `-d`, validates the JSON before sending, and cannot be combined with `--data`. ([06d1cdd](https://github.com/kud/jira-cli/commit/06d1cdd470d517e2779b25479f603667d47b0732))
- **The interactive TUI now runs React in production mode**, which makes it start and redraw faster. ([85f2a44](https://github.com/kud/jira-cli/commit/85f2a4411eafdd043511e21cd16a240b3b414569))
- **The TUI moves to Ink 8, so Node 22 or later is now required.** Tab counts and epic groups also look slightly different. ([cf4359a](https://github.com/kud/jira-cli/commit/cf4359acab84354105e4d4b53cb8c5eee00b1124))

<details>
<summary>Internal (5 commits)</summary>

- Enabled weekly grouped Dependabot updates and merged the first rounds: commander 15, TypeScript 7, tsup 9, vitest 5, the checkout and setup-node actions, and assorted type and tooling packages.

</details>

---

## 0.15.0 — 2026-11-23

### Highlights

- **Markdown bodies now render properly in Jira.** `issue create`, `issue edit`, `issue comment` and worklog comments turn `- [ ]` / `- [x]` items into real checkboxes, `**bold**` into bold, and bare URLs and `owner/repo#N` references into links. A fenced code block keeps its language and stays whole across blank lines. ([e026870](https://github.com/kud/jira-cli/commit/e0268704ede55219ebf0f82c1e27e50a7735e273))
- **Bare issue keys become links to your Jira site.** `Blocked by ABC-7` links `ABC-7` to its issue; standards such as `UTF-8` or `SHA-256` stay text, and nothing inside code is touched. ([e026870](https://github.com/kud/jira-cli/commit/e0268704ede55219ebf0f82c1e27e50a7735e273))

---

## 0.14.0 — 2026-11-23

### Highlights

- **Read workflows from the terminal.** The new read-only `workflow list`, `workflow get` and `workflow for` show statuses, transitions and conditions, and which workflow an issue type uses. ([5060f0d](https://github.com/kud/jira-cli/commit/5060f0d3408ca192a507d2639e94add6d52fe828))
- **Check your admin rights up front.** `whoami --permissions` reports global admin, and adding `--project KEY` or `--board ID` covers project and board admin too. ([34b8fc2](https://github.com/kud/jira-cli/commit/34b8fc2ca10d4489163c779798eb021e85bf8a5d), [82be0a1](https://github.com/kud/jira-cli/commit/82be0a1a087377bae0b478ce2d80a0c311605d8d))
- **A refused automation call now says what to do next.** On a 403, the error tells you whether you can manage rules in the web UI (Project settings > Automation). ([2d2653e](https://github.com/kud/jira-cli/commit/2d2653eb8fb217702f2e96f36ad38d03e7dd5bcf))
- **`sprint add` refusals name the missing permissions**: Schedule issues, Edit issues and Rank issues, instead of a bare API error. ([848a2c9](https://github.com/kud/jira-cli/commit/848a2c90518f726ed96b4d4a975230ebee89cc48))

### Fixes

- **Assigning by name now works when a display name contains a non-breaking or doubled space.** ([3a3e53e](https://github.com/kud/jira-cli/commit/3a3e53e02ce05cea2283c98cbe58efbe9e35711e))

---

## 0.13.1 — 2026-11-23

### Fixes

- **`assign`, and `--assignee` on `create` and `edit`, no longer pick the wrong person.** A name now resolves only on an exact, unique, active match; otherwise it refuses and lists the candidates. ([5569fcb](https://github.com/kud/jira-cli/commit/5569fcbda31ebd774ba542404d3405019c55da11))
- **A rejected assignment shows Jira's own error**, and the issue is read back so the recorded assignee is confirmed. ([5569fcb](https://github.com/kud/jira-cli/commit/5569fcbda31ebd774ba542404d3405019c55da11))

### Documentation

- **New usage guide pages and a rewritten README** with a clearer intro, feature list and usage. ([8f80959](https://github.com/kud/jira-cli/commit/8f80959779d8d1aff49a11cfdae5c8d8c18e9fe6), [6bf4f5a](https://github.com/kud/jira-cli/commit/6bf4f5a1a0a18e110bb8c845aedf1def399a41d8))
- **Clearer guidance on how `issue rank` is used.** ([f145dc4](https://github.com/kud/jira-cli/commit/f145dc415be9180b6c7d70ff0e9e4bc53e00d002))

<details>
<summary>Internal (3 commits)</summary>

- Added a project icon, pointed the package homepage at the project page, and bumped the checkout and setup-node actions to v7 in CI.

</details>

---

## 0.13.0 — 2026-11-04

### Highlights

- **Browse boards from the terminal.** `board list --project` shows a project's boards, and the new `board view <id>` shows columns and the board's filter JQL. ([0187c03](https://github.com/kud/jira-cli/commit/0187c03487d88a62d3efffb78d1fd1db483b9898))
- **Add to a description without retyping it.** `issue edit` takes `--prepend-description` and `--append-description`, keeping the existing content. ([0187c03](https://github.com/kud/jira-cli/commit/0187c03487d88a62d3efffb78d1fd1db483b9898))
- **Create an issue straight into a status.** `issue create --status "In Progress"` moves it after creation, and skips the move if it is already there. ([0187c03](https://github.com/kud/jira-cli/commit/0187c03487d88a62d3efffb78d1fd1db483b9898))
- **Read just the latest comments.** `issue comment list --last [n]` shows only the most recent ones. ([0187c03](https://github.com/kud/jira-cli/commit/0187c03487d88a62d3efffb78d1fd1db483b9898))
- **Rank issues to the top of a scope.** `issue rank ACME-1 --top --jql "project = ACME AND labels = urgent"` places the given issues above the first issue the query matches. ([0187c03](https://github.com/kud/jira-cli/commit/0187c03487d88a62d3efffb78d1fd1db483b9898))

---

## 0.12.0 — 2026-11-03

### Highlights

- **Manage Jira automation rules from the terminal.** New `automation` commands: `list`, `get`, `create`, `update`, `enable` and `disable`. ([c5b2524](https://github.com/kud/jira-cli/commit/c5b2524065d81076f60f3f17179dbffceaea0b0e))
- **Rule management needs the Jira administrator global permission.** Without it, Jira refuses the calls; the README now says so. ([c5b2524](https://github.com/kud/jira-cli/commit/c5b2524065d81076f60f3f17179dbffceaea0b0e))
- **Point at a different Automation API host when you need to.** Set `--host` or `ATLASSIAN_AUTOMATION_HOST`; setting `ATLASSIAN_CLOUD_ID` skips the cloud ID lookup. ([c5b2524](https://github.com/kud/jira-cli/commit/c5b2524065d81076f60f3f17179dbffceaea0b0e))

---

## 0.11.0 — 2026-10-30

### Highlights

- **`issue link` now works and tells you so.** It no longer fails with "Unexpected end of JSON input" after the link was created; the fix comes from `@kud/jira` 0.6.0. ([0b12c20](https://github.com/kud/jira-cli/commit/0b12c20764836b84ca9d7954d6c607de2b7d61f6))
- **See an issue's links with `issue link list`.** `issue view` also shows links and subtasks, in text and in `--json`. ([0b12c20](https://github.com/kud/jira-cli/commit/0b12c20764836b84ca9d7954d6c607de2b7d61f6))
- **Set parent, links and assignee when you create or edit.** `create` takes `--parent`, `--assignee` and repeatable `--link <type>:<KEY>`, validated before anything is created; `edit` takes `--parent` and `--assignee`. ([a06b1a8](https://github.com/kud/jira-cli/commit/a06b1a8e554b49350e93c17e5c0794e39f08765a))
- **Assign by name or email.** `assign` and `--assignee` search for the person, and refuse to guess when several match, listing them instead. ([a06b1a8](https://github.com/kud/jira-cli/commit/a06b1a8e554b49350e93c17e5c0794e39f08765a))
- **`issue view --fields` trims the output** to the fields you ask for, plus key and summary. ([a06b1a8](https://github.com/kud/jira-cli/commit/a06b1a8e554b49350e93c17e5c0794e39f08765a))
- **`transition` and `move` accept a target status name** as well as a transition name, and transitions are listed as name → status. ([a06b1a8](https://github.com/kud/jira-cli/commit/a06b1a8e554b49350e93c17e5c0794e39f08765a))

### Fixes

- **`jira api` prints nothing on an empty success** instead of `null`. ([a06b1a8](https://github.com/kud/jira-cli/commit/a06b1a8e554b49350e93c17e5c0794e39f08765a))

---

## 0.10.0 — 2026-10-27

### Highlights

- **You can now edit and delete from the terminal.** `issue delete`, `issue comment edit` and `delete`, and `issue worklog edit` and `delete` cover the clean-up jobs that used to need the browser. ([ac43832](https://github.com/kud/jira-cli/commit/ac43832a7b19f2422e3e5b6519de1afe54debc03))
- **Deletes ask before acting.** They prompt for confirmation, refuse to run unattended, and take `--yes` to skip the prompt in scripts. ([ac43832](https://github.com/kud/jira-cli/commit/ac43832a7b19f2422e3e5b6519de1afe54debc03))
- **New `attachment upload` command.** Files go up one at a time, so if one fails you can see which already landed. ([ac43832](https://github.com/kud/jira-cli/commit/ac43832a7b19f2422e3e5b6519de1afe54debc03))
- **Plan sprints and reorder the backlog without leaving the CLI.** `sprint add` and `backlog add` move issues in, and `issue rank` places one with exactly one of `--before` or `--after`. ([ac43832](https://github.com/kud/jira-cli/commit/ac43832a7b19f2422e3e5b6519de1afe54debc03))
- **Manage remote links from the CLI.** `issue remotelink list`, `add` and `remove` handle the external links on an issue. ([ac43832](https://github.com/kud/jira-cli/commit/ac43832a7b19f2422e3e5b6519de1afe54debc03))

<details>
<summary>Internal (1 commit)</summary>

- Bumped `@kud/jira` to 0.5.0 for the new client methods.

</details>

---

## 0.9.0 — 2026-10-02

### Highlights

- **The board now draws itself straight away instead of behind a full-screen spinner.** On a cold load you get a skeleton in the board's own frame, with the real tabs and `(–)` counts, and the tabs are fetched ahead of the rows so nothing shifts when they arrive. The border never moves, and the spinner stays only as a fallback if the tabs fail to load. ([fc7cab0](https://github.com/kud/jira-cli/commit/fc7cab0e13d510dcb0a540d0abe1368bc53510f2))
- **Refreshing, flipping `a` (all/mine) and searching no longer blank the board.** The rows stay on screen while the title shows `↻ refreshing…`. ([fc7cab0](https://github.com/kud/jira-cli/commit/fc7cab0e13d510dcb0a540d0abe1368bc53510f2))
- **The frame always fills the terminal and follows resizes.** ([fc7cab0](https://github.com/kud/jira-cli/commit/fc7cab0e13d510dcb0a540d0abe1368bc53510f2))
- **Search no longer resets your scope to "mine" too early.** The reset now happens only once the board reload succeeds, so the label doesn't flip prematurely or after a failed reload. ([fc7cab0](https://github.com/kud/jira-cli/commit/fc7cab0e13d510dcb0a540d0abe1368bc53510f2))
- **`@kud/ink-ui` jumps 0.28.2 → 0.32.0 and `@kud/jira-ink` 0.10.0 → 0.11.0**, which supplies the skeleton and tab helpers. The transitive `@kud/ink-markdown` 0.3.2 also drops `markdown-it` from the install tree. ([903a8e2](https://github.com/kud/jira-cli/commit/903a8e2c3b38ea071eae3432f411107b3d1424b2))

---

## 0.8.0 — 2026-09-25

### Highlights

- **`issue list` and `search` now warn when a result may be cut short.** Jira's `/search/jql` endpoint never reports a total, so a page that comes back exactly as full as `--limit` asked for is the only signal there might be more — the warning is printed on stderr and fires on that heuristic by design, including the rare case where the result count genuinely lands on the limit with nothing left. stdout and `--json` output are untouched either way, so anything parsing them sees no difference. ([cb46536](https://github.com/kud/jira-cli/commit/cb465369c6e28b54d22219a7f506e6d0025923d3))
- **`--json` now exits 3 when that truncation warning fires — a new, documented exit code.** Table output still warns but keeps exiting 0, so `jira issue list && …` chains keep working unchanged; only scripts consuming `--json` need to know about the new code. ([089f08d](https://github.com/kud/jira-cli/commit/089f08d84906293afad0482b08d3bced745ae314))

---

## 0.7.0 — 2026-09-22

### Highlights

- **Moving an issue no longer takes it off the screen.** Picking a transition used to drop a full-screen spinner over the view and re-fetch the whole issue, so the ticket you were reading vanished for two round trips. The detail page now stays mounted throughout: a dim `⋯ moving` marks the summary while Jira decides, the new status is written in from the transition's own target the moment it's accepted, and there's no re-fetch at all. A rejected move leaves the issue exactly where it was, with Jira's own first line shown in the frame instead of blanking the view for an error screen with a retry key. ([5ad2d9d](https://github.com/kud/jira-cli/commit/5ad2d9d6693f0dfca471dfa73f8551a065b4e1c4))
- **The board now says where a fenced parent is.** A task whose epic has no row on the current board carries that epic's tab when it's yours, or `@FirstName` / `unassigned` when it isn't — from one extra `key in (…)` search fired after the rows are already on screen, so it never holds up first paint. ([5ad2d9d](https://github.com/kud/jira-cli/commit/5ad2d9d6693f0dfca471dfa73f8551a065b4e1c4))
- **Epics that have fallen behind are now marked `behind`** — parked Off board while a child has started, or still open once every child is Done. ([5ad2d9d](https://github.com/kud/jira-cli/commit/5ad2d9d6693f0dfca471dfa73f8551a065b4e1c4))
- **`@kud/jira-ink` jumps 0.5.0 → 0.10.0**, bringing bottom-up epic placement (an epic is placed by its children, so it heads a group in every tab it has one in, with per-tab counts changing to match), a five-glyph priority column (`⇈ ↑ = ↓ ⇊` replacing the old `▲`/`▼`), the issue detail collapsed into one continuous document instead of three tabs, and a real tree grammar (`├─`/`└─` with stems). ([47e9a81](https://github.com/kud/jira-cli/commit/47e9a81b625d0d7b3d8594e0ac89da0fae3f8376))

---

## 0.6.2 — 2026-09-14

### Highlights

- **The title row is cockpit's.** `🎫 Jira    7 items  ·  @you  updated 2m ago  ╌╌╌╌` — count padded so the header never shuffles, your name plain, freshness dim, a dotted rule to the edge; the detail page carries the issue key in the same row. The frame is now `@kud/ink-ui` 0.28's `Page`, so every `@kud` TUI draws the same one. ([45c9dbc](https://github.com/kud/jira-cli/commit/45c9dbca685235ed77075d9fd1864d628b4ac9a6))

---

## 0.6.1 — 2026-09-14

### Highlights

- **One navigation contract.** `q` quits from anywhere — except while you are typing in the search box or a comment, where it is a letter. `esc` and `⌫` go back exactly one level: a prompt, then the issue, then nothing. Every page ends its footer the same way: `⌫ back` where there is somewhere to go back to, then `? help`, then `q quit`. Built on `@kud/ink-ui` 0.27's `useAppKeys` and `@kud/jira-ink` 0.4, whose views no longer bind keys of their own. ([bc7e63e](https://github.com/kud/jira-cli/commit/bc7e63eb9a541aeafc6f34c2148895c9d8d648cd))

---

## 0.6.0 — 2026-09-14

### Highlights

- **`--board <id>` on the bare `jira` command now shapes the board's tabs around that board's own columns**, matched by status id, with an **Off board** tab catching any status no column claims — instead of the fixed To do/In progress/Done split. `defaultBoard` in the config file does the same without the flag. Hand-written `tabs` in the config file still win over both, for full manual control. ([d78a45c](https://github.com/kud/jira-cli/commit/d78a45c174082be609b2aef08b45db311eb26d0d))
- **The issue detail page's description now fills the available space** instead of being cut up to three lines short, fixed upstream in `@kud/jira-ink` 0.3.1. ([d78a45c](https://github.com/kud/jira-cli/commit/d78a45c174082be609b2aef08b45db311eb26d0d))
- **`x` clears a committed search; `esc` no longer does.** `esc` now consistently pops the current layer instead of also editing filter state underneath it. ([d78a45c](https://github.com/kud/jira-cli/commit/d78a45c174082be609b2aef08b45db311eb26d0d))

<details>
<summary>Internal (1 commit)</summary>

- Board rendering and JQL helpers moved out of this repo and into `@kud/jira-ink` and `@kud/jira` (pinned to 0.3.1 and 0.4.0), with `list.tsx`/`board.ts` and `jql.ts` removed in favour of the shared packages.

</details>

---

## 0.5.3 — 2026-09-14

### Highlights

- **Every screen now sits inside the same frame** — the loading spinner and errors, the transition/comment/assign prompts, and the issue detail all get consistent chrome, where the loader used to float outside the border at startup and the detail page had no frame at all. ([0e03fcd](https://github.com/kud/jira-cli/commit/0e03fcdc168e2e7ad2b1f2b75df7611242f1d02f))
- The detail page keeps the app's title row up top (`🎫 Jira   SHOP-412 · Bug`), matching every other screen instead of standing apart from them. ([0e03fcd](https://github.com/kud/jira-cli/commit/0e03fcdc168e2e7ad2b1f2b75df7611242f1d02f))

---

## 0.5.2 — 2026-09-14

### Highlights

- **`←` and `→` now switch tabs on the board, alongside `⇥`** — the footer hint reads `←→ tab`. ([cefc747](https://github.com/kud/jira-cli/commit/cefc747bf76ec72a98dbcb7f3042a93f80a8291b))

---

## 0.5.1 — 2026-09-14

### Highlights

- **An epic that's itself in the current tab now heads its own group as a selectable row**, with its children hanging underneath it (`└─`) — instead of appearing twice, once as a plain fence line and again as an orphan under "No epic". A fence line is still shown for a parent that isn't in the tab. Groups are separated by a blank line, and the title bar now has a line of air before the tabs. ([016a0cb](https://github.com/kud/jira-cli/commit/016a0cb73953ec24d6ba2f56ecb32cd79ea27bf9))

---

## 0.5.0 — 2026-09-14

### Highlights

- **The issue list is now a board, tabbed by Jira's own status categories** (To do, In progress, Done) rather than by status name — so the same layout works on any instance, no board config required. Rows group under their epic, each carrying a type pill, a priority glyph, and how long it's been sitting there. ([44c798d](https://github.com/kud/jira-cli/commit/44c798d2f3b17820ff2d8056a91030f146c20a88))
- **`/` opens search, and it understands what you typed.** Plain words narrow the current list live as you type (title, summary, comments) and run as a `text ~` search within your issues on enter; anything shaped like JQL is detected automatically and replaces the scope instead. `⇥` flips between the two modes by hand, and a bad JQL query surfaces Jira's own error message rather than failing silently. ([44c798d](https://github.com/kud/jira-cli/commit/44c798d2f3b17820ff2d8056a91030f146c20a88))
- **`a` now toggles the full picture, not just a filter tweak** — off shows open issues plus anything closed in the last 14 days, on shows everything. ([44c798d](https://github.com/kud/jira-cli/commit/44c798d2f3b17820ff2d8056a91030f146c20a88))
- `@kud/jira-ink` bumped to 0.2.1. ([44c798d](https://github.com/kud/jira-cli/commit/44c798d2f3b17820ff2d8056a91030f146c20a88))

---

## 0.4.1 — 2026-09-11

<details>
<summary>Internal (3 commits)</summary>

- Config loading (`loadConfig`, `readFileConfig`, `configPath`) moved out of the CLI and into the `@kud/jira` core (bumped to 0.3.0), with no behavioural change — `src/config.ts` is gone, and the CLI now consumes the shared implementation.
- The TUI's issue detail screen was extracted into a new `@kud/jira-ink` package (0.1.0) — `IssueDetailView`, `IssueDetail`, `Transition`, and the fetch mapping now live there so other apps (cockpit included) can mount the same screen; `src/tui/detail.tsx` is gone and `data.ts` delegates to jira-ink's `issueDetailOf`/`transitionsOf`. `@kud/ink-ui` and `ink` were aligned to 0.25.0/7.1.1 so a host loading both packages holds a single copy.
- Nothing changes for a user of the CLI: same commands, same TUI, same keys.

</details>

---

## 0.4.0 — 2026-09-02

### Highlights

- **Issue views now show the parent ticket.** `jira issue view <KEY>` and the TUI's detail pane display a `parent` row above `status`, carrying the parent's key and summary, whenever the issue actually has one — a subtask's parent is an ordinary ticket, so this deliberately says `parent` rather than `epic`. Getting the field back required a matching bump in the `@kud/jira` core (0.2.1), which now asks every search for it. ([d7bc8af](https://github.com/kud/jira-cli/commit/d7bc8afe05b018446cca38f5620cf42ac7e68df4))
- **`--screen` now accepts inline `=value` syntax**, alongside the existing spaced form, so `--screen=board` works the same as `--screen board`. The TUI's issue-list header also got a touch more breathing room. ([8105312](https://github.com/kud/jira-cli/commit/810531201e71de0730a19ebdfa0480d498dfca9f))

---

## 0.2.1 — 2026-08-14

### Highlights

- **The CLI works again.** It was built against `POST /rest/api/3/search`, which Atlassian has since removed (the endpoint now returns `410 Gone`), so every list and search command was dead on arrival. It's rebuilt on `/rest/api/3/search/jql` with cursor-based pagination, including a defensive stop condition since that cursor has been known to loop. ([e85c387](https://github.com/kud/jira-cli/commit/e85c38774b69a25f29706cd89e80ed3ca814807e))
- **Attachments are now readable, not just listed.** `jira attachment list` shows each attachment alongside the comment or description it came from; text files print straight to stdout, binaries download with `get`. Getting there meant discovering that ADF media nodes and Jira's own attachment records use different id spaces — the two are joined by matching filename (`attrs.alt`), not id. This closes a real gap in the Atlassian MCP, which can tell you a file exists but never what's in it. ([e85c387](https://github.com/kud/jira-cli/commit/e85c38774b69a25f29706cd89e80ed3ca814807e), [9e441d2](https://github.com/kud/jira-cli/commit/9e441d2a3816118a0f8f986eeb1d4dc42ca3d9e5))
- **Custom fields are configured, not hardcoded.** The old build baked in `customfield_10002`; `jira fields` now discovers each Jira instance's own custom fields, and a config file names the ones you care about. ([e85c387](https://github.com/kud/jira-cli/commit/e85c38774b69a25f29706cd89e80ed3ca814807e))
- **The interface is plain and scriptable.** The Ink/React/opentui terminal UI is gone in favour of monochrome text output, `--json` on every read command, colour that turns off automatically when piped, and stable exit codes (1 for Jira/usage errors, 2 for environment problems, 4 for unauthenticated). ([e85c387](https://github.com/kud/jira-cli/commit/e85c38774b69a25f29706cd89e80ed3ca814807e))
- **Comments and descriptions read and write as Markdown.** ADF (Atlassian's rich-text format) converts to Markdown for reading and back for writing, so you can draft a comment or description in a normal editor rather than fighting Jira's document format. ([e85c387](https://github.com/kud/jira-cli/commit/e85c38774b69a25f29706cd89e80ed3ca814807e), [9e441d2](https://github.com/kud/jira-cli/commit/9e441d2a3816118a0f8f986eeb1d4dc42ca3d9e5))
- **Broad coverage in one tool.** Around 45 commands across issues (including create, edit, assign, comment, link, watch, worklog), attachments, projects, boards, sprints, epics, users, and instance metadata, plus a raw `api` passthrough for anything not yet wrapped. ([9e441d2](https://github.com/kud/jira-cli/commit/9e441d2a3816118a0f8f986eeb1d4dc42ca3d9e5))
- **Setup is one command.** `jira init --base-url ... --email ...` writes `~/.config/jira/config.json`; only the API token comes from the environment (`ATLASSIAN_API_TOKEN`), with `ATLASSIAN_BASE_URL`/`ATLASSIAN_USER_EMAIL` available as overrides for a second instance. ([e85c387](https://github.com/kud/jira-cli/commit/e85c38774b69a25f29706cd89e80ed3ca814807e))

<details>
<summary>Internal (2 commits)</summary>

- Added a CI workflow (typecheck/test/build) and an npm publish workflow triggered on tag push; extracted the Jira API/ADF layer into the standalone `@kud/jira` package, which this CLI now consumes as a dependency with no behavioural change.

</details>

---
