import { readFileSync } from "node:fs"
import type { Command } from "commander"
import {
  adfToMarkdown,
  errorMessagesOf,
  flattenIssueLinks,
  isJiraApiError,
  type JiraClient,
  type JiraComment,
  type JiraIssueLink,
  type JiraIssueLinkType,
  type JiraTransition,
  type JiraUser,
} from "@kud/jira"
import { table, truncate } from "../output/format.js"
import { confirmDestructive } from "./confirm.js"
import { collect, listFieldSugar, resolveFields } from "./fields.js"
import { explainRefusal } from "./refusals.js"
import { context, exitError, printJson } from "./context.js"
import { MARKDOWN_HELP, REPLY_HELP, replyLine, toAdf } from "./markdown.js"

/**
 * Exactly one anchor: Jira's rank endpoint moves issues relative to a single
 * other issue, so "neither" has nothing to aim at and "both" is two orders
 * competing. Checked here rather than left to Jira so the error says which
 * flag was missing.
 */
export const rankPosition = (options: {
  before?: string
  after?: string
  top?: boolean
  jql?: string
}): { before: string } | { after: string } | { top: true; jql: string } => {
  const { before, after, top, jql } = options
  if (top) {
    if (!jql) throw exitError(1, "--top requires --jql")
    if (before || after)
      throw exitError(
        1,
        "--top is mutually exclusive with --before and --after",
      )
    return { top: true, jql }
  }
  if (jql)
    throw exitError(
      1,
      "--jql needs --top; use --before or --after to rank against an issue",
    )
  if (before && after) throw exitError(1, "pass --before or --after, not both")
  if (!before && !after)
    throw exitError(1, "pass one of --before <key> or --after <key>")
  if (before) return { before }
  return { after: after as string }
}

/** `-` means stdin, so a comment can be piped in from anything. */
export const readBody = (value: string): string =>
  value === "-" ? readFileSync(0, "utf8") : value

/**
 * A project key is the issue key's prefix up to the dash, which is what the
 * assignability search needs. Assignability is issue-scoped in Jira, so any
 * resolve against an issue key prefers that search over a global one.
 */
const projectOf = (issueKey: string): string => issueKey.split("-")[0]

export const TRANSITION_HINT =
  "the argument may be either the transition name or its target status"

/**
 * Returns the matched transition or throws an ExitError.
 */
export const resolveTransition = (
  transitions: JiraTransition[],
  key: string,
  status: string,
): JiraTransition => {
  const wanted = status.toLowerCase()
  const byName = transitions.filter(
    (t) => t.name.toLowerCase() === wanted || t.id === status,
  )
  const byTarget = transitions.filter(
    (t) => t.to?.name.toLowerCase() === wanted,
  )
  // A transition name always wins over a status name, ids keep working
  // as they always have, and a status that several transitions reach is
  // refused rather than resolved to whichever came first. Only the
  // status reading is ambiguous-checkable: a named transition settles
  // the move even when other transitions reach the same status.
  const match =
    byName.length > 0
      ? byName.length === 1
        ? byName[0]
        : undefined
      : byTarget.length === 1
        ? byTarget[0]
        : undefined
  if (byName.length > 1) {
    throw exitError(
      1,
      `'${status}' matches ${byName.length} transitions on ${key}: ${byName
        .map((t) => `${t.name} → ${t.to?.name ?? "—"}`)
        .join("; ")}`,
    )
  }
  if (byName.length === 0 && byTarget.length > 1) {
    throw exitError(
      1,
      `${byTarget.length} transitions reach '${status}' on ${key}: ${byTarget
        .map((t) => `${t.name} → ${t.to?.name ?? "—"}`)
        .join("; ")}\nUse a transition name instead`,
    )
  }
  if (!match) {
    throw exitError(
      1,
      `no transition or status '${status}' on ${key}. Available:\n${transitions
        .map((t) => `  ${t.name} → ${t.to?.name ?? "—"}`)
        .join("\n")}\n${TRANSITION_HINT}`,
    )
  }
  return match
}

/**
 * A transition that may carry fields and a comment, for screens that ask for
 * either. Without a comment it goes through the core client as before; with
 * one, the comment rides in `update`, which is the only place the transition
 * endpoint takes it.
 * https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-post
 */
export const applyTransition = async (
  client: JiraClient,
  key: string,
  transitionId: string,
  extra: {
    resolution?: string
    fields?: Record<string, unknown>
    comment?: string
  } = {},
): Promise<void> => {
  const fields: Record<string, unknown> = {
    ...(extra.resolution ? { resolution: { name: extra.resolution } } : {}),
    ...extra.fields,
  }
  if (!extra.comment) {
    await client.transitionIssue(
      key,
      transitionId,
      Object.keys(fields).length ? fields : undefined,
    )
    return
  }
  await client.request(
    `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`,
    {
      method: "POST",
      body: JSON.stringify({
        transition: { id: transitionId },
        ...(Object.keys(fields).length ? { fields } : {}),
        update: {
          comment: [{ add: { body: await toAdf(readBody(extra.comment)) } }],
        },
      }),
    },
  )
}

/**
 * A link by its ID, or by the other issue's key. Two issues can be joined by
 * more than one link (Blocks and Relates, say), and deleting the wrong one is
 * the kind of quiet mistake a confirmation would not catch, so that case
 * needs --type.
 */
export const pickLink = (
  links: JiraIssueLink[],
  key: string,
  target: string,
  type?: string,
): JiraIssueLink => {
  if (/^\d+$/.test(target)) {
    const byId = links.find((l) => l.id === target)
    if (!byId) throw exitError(1, `${key} has no link with ID ${target}`)
    return byId
  }
  const wanted = target.toUpperCase()
  const toTarget = links.filter(
    (l) =>
      (l.outwardIssue?.key ?? l.inwardIssue?.key)?.toUpperCase() === wanted,
  )
  const matching = type
    ? toTarget.filter((l) =>
        [l.type.name, l.type.inward, l.type.outward]
          .filter(Boolean)
          .some((n) => n?.toLowerCase() === type.toLowerCase()),
      )
    : toTarget
  if (matching.length === 1) return matching[0] as JiraIssueLink
  if (toTarget.length === 0)
    throw exitError(1, `${key} has no link to ${target}`)
  if (matching.length === 0)
    throw exitError(
      1,
      `${key} has no ${type} link to ${target}; it has: ${toTarget.map((l) => l.type.name).join(", ")}`,
    )
  throw exitError(
    1,
    `${key} has ${matching.length} links to ${target} (${matching
      .map((l) => `${l.type.name}, ID ${l.id}`)
      .join("; ")}) — pass --type or the link ID`,
  )
}

/** Commander's repeatable-option collection for `--link <type:key>`. */
const collectLink = (value: string, prior: string[]): string[] => [
  ...prior,
  value,
]

const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : String(e)

/**
 * `--link` is validated against the instance's own link type names before
 * anything is created — an unknown type, or a value with no `:KEY`, must fail
 * while the issue still does not exist.
 */
const linkTypes = (ctx: {
  client: Pick<JiraClient, "getIssueLinkTypes">
}): Promise<JiraIssueLinkType[]> =>
  ctx.client.getIssueLinkTypes().then(({ issueLinkTypes }) => issueLinkTypes)

const parseLinkSpecs = (
  link: string[] | undefined,
  types: JiraIssueLinkType[],
): { type: string; key: string }[] => {
  if (!link?.length) return []
  const titles = types.map((t) => t.name)
  return link.map((spec) => {
    const colon = spec.indexOf(":")
    const type = colon === -1 ? undefined : spec.slice(0, colon)
    const key = colon === -1 ? undefined : spec.slice(colon + 1)
    if (!type || !key)
      throw exitError(
        1,
        `malformed --link '${spec}' — expected <type>:<KEY>, e.g. Relates:ABC-2`,
      )
    const resolved = types.find(
      (t) => t.name.toLowerCase() === type.toLowerCase(),
    )
    if (!resolved)
      throw exitError(1, `no link type '${type}'. Valid: ${titles.join(", ")}`)
    return { type: resolved.name, key }
  })
}

export const resolveAccountId = async (
  who: string,
  projectKey?: string,
): Promise<string | null> => {
  if (who === "none" || who === "unassigned") return null
  if (who === "me") return (await context().client.getMe()).accountId
  // An account id is already unambiguous; anything else needs a lookup, and a
  // lookup that does not land on one active, assignable person must refuse
  // rather than guess.
  if (/^[0-9a-f]{24}$|:/.test(who)) return who

  const ctx = context()
  // The assignability search runs wherever the project is known, and falls
  // back to a global search when it names nobody — so `issue assign` still
  // finds a person the project list holds back, and `--assignee` on a bare
  // name works without a project context.
  const assignable = projectKey
    ? await ctx.client.searchAssignableUsers(who, projectKey)
    : []
  const candidates =
    assignable.length > 0 ? assignable : await ctx.client.searchUsers(who)

  if (candidates.length === 0) throw exitError(1, `no user matching '${who}'`)

  // Jira's user search is fuzzy: a query for a deactivated person returns a
  // *different* active near-name, and taking the sole result would silently
  // assign the wrong person. So only an exact, unique, active match proceeds;
  // everything else refuses and lists what was found. "Exact" is a
  // case-insensitive match on the display name or email, never a prefix.
  // Whitespace is folded on both sides: a display name carrying a
  // non-breaking or doubled space would otherwise never match its own
  // spelling typed at a prompt.
  const fold = (s: string | undefined): string | undefined =>
    s?.replace(/\s+/gu, " ").trim().toLowerCase()
  const wanted = fold(who)
  const exact = candidates.filter(
    (u) => fold(u.displayName) === wanted || fold(u.emailAddress) === wanted,
  )
  const active = exact.filter((u) => u.active !== false)

  if (active.length === 1) return active[0].accountId

  // Every candidate on stderr, so the message alone is enough to restate the
  // ask without another round trip; an email when the instance exposes one,
  // and an inactive marker so a refused deactivated account is legible.
  for (const u of candidates) process.stderr.write(`${candidateLine(u)}\n`)
  throw exitError(
    1,
    active.length > 1
      ? `'${who}' matches ${active.length} active users exactly — retry with an account id or email`
      : exact.length > 0
        ? `'${who}' matches only inactive or unassignable users — retry with an assignable account`
        : `'${who}' has no exact match among ${candidates.length} result${
            candidates.length === 1 ? "" : "s"
          } — retry with the exact name, email, or account id`,
  )
}

const candidateLine = (u: JiraUser): string =>
  `${u.displayName}${u.emailAddress ? `  ${u.emailAddress}` : ""}  ${u.accountId}${
    u.active === false ? "  (inactive)" : ""
  }`

export const registerIssueWriteCommands = (issue: Command): void => {
  issue
    .command("create")
    .description("create an issue")
    .requiredOption("-p, --project <key>", "project key")
    .requiredOption("-t, --type <type>", "issue type, e.g. Task")
    .requiredOption("-s, --summary <text>", "summary")
    .option("-b, --body <text>", "description; '-' reads stdin")
    .option("-a, --assignee <who>", "assignee, or 'me'")
    .option("-l, --label <label...>", "labels")
    .option("--priority <name>", "priority name")
    .option("--parent <key>", "parent issue key")
    .option(
      "--link <type:key>",
      "link the new issue to another, repeatable, e.g. Relates:ABC-2",
      collectLink,
      [] as string[],
    )
    .option(
      "--status <name>",
      "transition the new issue to this status after creation",
    )
    .option(
      "-f, --field <name=value>",
      'set any field by name or ID, repeatable, e.g. "Story Points=5"',
      collect,
      [] as string[],
    )
    .option(
      "--component <name>",
      "component, repeatable",
      collect,
      [] as string[],
    )
    .option(
      "--fix-version <name>",
      "fix version, repeatable",
      collect,
      [] as string[],
    )
    .option("--json", "emit JSON")
    .addHelpText("after", MARKDOWN_HELP)
    .action(
      async (options: {
        project: string
        type: string
        summary: string
        body?: string
        assignee?: string
        label?: string[]
        priority?: string
        parent?: string
        link?: string[]
        status?: string
        json?: boolean
        field: string[]
        component: string[]
        fixVersion: string[]
      }) => {
        const ctx = context()
        const fields: Record<string, unknown> = {
          project: { key: options.project },
          issuetype: { name: options.type },
          summary: options.summary,
        }
        if (options.body)
          fields["description"] = await toAdf(readBody(options.body))
        if (options.label) fields["labels"] = options.label
        if (options.priority) fields["priority"] = { name: options.priority }
        if (options.parent) fields["parent"] = { key: options.parent }
        if (options.assignee)
          fields["assignee"] = {
            accountId: await resolveAccountId(
              options.assignee,
              options.project,
            ),
          }
        Object.assign(
          fields,
          await resolveFields(ctx.client, options.field),
          listFieldSugar(options),
        )

        // Known-bad link specs must stop before anything is created, so the
        // types are fetched and validated up front, and the links themselves
        // are only attempted once the issue exists. Direction is pass-through:
        // the new issue goes to the client as outwardIssue, the --link key as
        // inwardIssue.
        const links = options.link?.length
          ? parseLinkSpecs(options.link, await linkTypes(ctx))
          : []

        const created = await ctx.client.createIssue(fields)
        if (options.json) printJson(created)
        else process.stdout.write(`${created.key}\n`)

        for (const link of links) {
          try {
            await ctx.client.linkIssues(link.type, created.key, link.key)
          } catch (e) {
            // The issue exists regardless; its key was already printed, and
            // the failure exit must not read as a fully successful create.
            throw exitError(
              1,
              `created ${created.key}, but the ${link.type} link to ${link.key} failed: ${messageOf(e)}`,
            )
          }
          process.stderr.write(
            `linked ${created.key} ${link.type} ${link.key}\n`,
          )
        }

        // The key was already printed; the failure exit must not read as a
        // fully successful create.
        if (options.status) {
          try {
            const found = await ctx.client.getIssue(created.key)
            const currentStatus = found.fields.status?.name
            if (
              currentStatus &&
              currentStatus.toLowerCase() === options.status.toLowerCase()
            ) {
              process.stderr.write(
                `${created.key} is already in '${currentStatus}', not moving\n`,
              )
            } else {
              const { transitions } = await ctx.client.getTransitions(
                created.key,
              )
              const match = resolveTransition(
                transitions,
                created.key,
                options.status,
              )
              await ctx.client.transitionIssue(created.key, match.id)
              process.stderr.write(
                `moved ${created.key} to ${match.to?.name ?? match.name}\n`,
              )
            }
          } catch (e) {
            throw exitError(
              1,
              `created ${created.key}, but moving it to ${options.status} failed: ${messageOf(e)}`,
            )
          }
        }
      },
    )

  issue
    .command("edit <key>")
    .description("change an issue's fields")
    .option("-s, --summary <text>", "new summary")
    .option("-b, --body <text>", "new description; '-' reads stdin")
    .option(
      "--prepend-description <md>",
      "prepend markdown to the description; '-' reads stdin",
    )
    .option(
      "--append-description <md>",
      "append markdown to the description; '-' reads stdin",
    )
    .option("-l, --label <label...>", "replace labels")
    .option("--priority <name>", "priority name")
    .option("--parent <key>", "parent issue key; 'none' clears it")
    .option("-a, --assignee <who>", "assignee; 'me' or 'none' both work")
    .option(
      "-f, --field <name=value>",
      "set any field by name or ID, repeatable; 'none' clears it",
      collect,
      [] as string[],
    )
    .option(
      "--component <name>",
      "replace components, repeatable",
      collect,
      [] as string[],
    )
    .option(
      "--fix-version <name>",
      "replace fix versions, repeatable",
      collect,
      [] as string[],
    )
    .addHelpText("after", MARKDOWN_HELP)
    .action(
      async (
        key: string,
        options: {
          summary?: string
          body?: string
          prependDescription?: string
          appendDescription?: string
          label?: string[]
          priority?: string
          parent?: string
          assignee?: string
          field: string[]
          component: string[]
          fixVersion: string[]
        },
      ) => {
        if (
          options.body &&
          (options.prependDescription || options.appendDescription)
        )
          throw exitError(
            2,
            "--prepend-description and --append-description are mutually exclusive with --body",
          )
        if (
          options.prependDescription === "-" &&
          options.appendDescription === "-"
        )
          throw exitError(
            2,
            "--prepend-description and --append-description both read stdin; run two edits instead",
          )

        const fields: Record<string, unknown> = {}
        if (options.summary) fields["summary"] = options.summary
        if (options.body)
          fields["description"] = await toAdf(readBody(options.body))
        if (options.label) fields["labels"] = options.label
        if (options.priority) fields["priority"] = { name: options.priority }
        if (options.parent !== undefined)
          fields["parent"] =
            options.parent === "none" ? null : { key: options.parent }
        if (options.assignee) {
          const accountId = await resolveAccountId(
            options.assignee,
            projectOf(key),
          )
          fields["assignee"] = accountId ? { accountId } : null
        }

        if (options.prependDescription || options.appendDescription) {
          const ctx = context()
          const issue = await ctx.client.getIssue(key)
          const existingDescription = issue.fields.description
          let existingContent: unknown[] = []
          if (
            existingDescription &&
            typeof existingDescription === "object" &&
            "content" in existingDescription
          ) {
            existingContent = (existingDescription as { content: unknown[] })
              .content
          }
          const prependContent = options.prependDescription
            ? (await toAdf(readBody(options.prependDescription))).content
            : []
          const appendContent = options.appendDescription
            ? (await toAdf(readBody(options.appendDescription))).content
            : []
          fields["description"] = {
            type: "doc",
            version: 1,
            content: [...prependContent, ...existingContent, ...appendContent],
          }
        }

        Object.assign(
          fields,
          await resolveFields(context().client, options.field),
          listFieldSugar(options),
        )

        if (Object.keys(fields).length === 0)
          throw exitError(2, "nothing to change — pass at least one option")

        await context().client.updateIssue(key, fields)
        process.stderr.write(`${key} updated\n`)
      },
    )

  issue
    .command("delete <key>")
    .description("delete an issue, permanently")
    .option("--yes", "skip the confirmation")
    .action(async (key: string, options: { yes?: boolean }) => {
      await confirmDestructive(`permanently delete ${key}`, options)
      await context().client.deleteIssue(key)
      process.stderr.write(`deleted ${key}\n`)
    })

  issue
    .command("assign <key> <who>")
    .description("assign an issue; 'me', a name, or 'none' all work")
    .action(async (key: string, who: string) => {
      const ctx = context()
      // The assignability search runs for the issue's own project, since that
      // is who the issue can actually be assigned to.
      const accountId = await resolveAccountId(who, projectOf(key))
      try {
        await ctx.client.assignIssue(key, accountId)
      } catch (e) {
        // Jira answers an unassignable account with a 400 ("… cannot be
        // assigned issues", typically deactivated). Surface its own words and
        // fail — never let it fall through to a success line.
        if (isJiraApiError(e))
          throw exitError(
            1,
            `could not assign ${key}: ${errorMessagesOf(e).join("; ")}`,
          )
        throw e
      }
      // Read the issue back so the outcome shown is Jira's own, not what we
      // asked for: a request Jira quietly ignores would otherwise read as a
      // clean success.
      const after = await ctx.client.getIssue(key)
      process.stderr.write(
        `${key} assigned to ${after.fields.assignee?.displayName ?? "nobody"}\n`,
      )
    })

  const comment = issue
    .command("comment")
    .description("read and write comments")

  comment
    .command("list <key>")
    .alias("ls")
    .description("comments on an issue")
    .option("--json", "emit JSON")
    .option("--last [n]", "show only the n most recent comments (default 1)")
    .action(
      async (
        key: string,
        options: { json?: boolean; last?: string | boolean },
      ) => {
        const ctx = context()
        let lastN: number | undefined
        if (options.last !== undefined) {
          // Digits only: Number() reads "1e1" and "0x10" as integers too.
          const raw = options.last === true ? "1" : String(options.last)
          if (!/^\d+$/.test(raw) || Number(raw) < 1)
            throw exitError(2, "--last requires a positive integer")
          lastN = Number(raw)
        }
        // orderBy=-created with maxResults asks only for the newest n comments
        // from an issue of any length, but they arrive newest-first.
        let comments: JiraComment[]
        if (lastN !== undefined) {
          const response = await ctx.client.request<{
            comments: JiraComment[]
          }>(
            `/rest/api/3/issue/${encodeURIComponent(key)}/comment?orderBy=-created&maxResults=${lastN}`,
          )
          comments = response.comments.reverse()
        } else {
          comments = (await ctx.client.getComments(key)).comments
        }
        if (options.json) return printJson(comments)
        process.stdout.write(
          `${comments
            .map((c) =>
              [
                `${ctx.out.bold(c.author?.displayName ?? "unknown")} ${ctx.out.dim(
                  `${c.created?.slice(0, 10) ?? ""}  ${c.id}`,
                )}`,
                ...replyLine(c, ctx.out.dim),
                adfToMarkdown(c.body, undefined, { mentions: "text" }),
              ].join("\n"),
            )
            .join("\n\n")}\n`,
        )
      },
    )

  comment
    .command("add <key> <body>")
    .description("comment on an issue; '-' reads stdin")
    .option(
      "--reply-to <commentId>",
      "post as a threaded reply to this comment (numeric id, from `comment list`)",
    )
    .addHelpText("after", `${MARKDOWN_HELP}${REPLY_HELP}`)
    .action(
      async (key: string, body: string, options: { replyTo?: string }) => {
        const parent = options.replyTo
        // Digits only, checked before any lookup or send: Jira expects a
        // number, and Number() would also accept "1e3" or "0x10".
        if (parent !== undefined && !/^\d+$/.test(parent))
          throw exitError(
            1,
            `--reply-to needs a numeric comment id, got '${parent}'`,
          )
        const adf = await toAdf(readBody(body))
        if (parent === undefined) {
          await context().client.addComment(key, adf)
          process.stderr.write(`commented on ${key}\n`)
          return
        }
        try {
          await context().client.addComment(key, adf, {
            parentId: Number(parent),
          })
          process.stderr.write(`replied to comment ${parent} on ${key}\n`)
        } catch (e) {
          if (isJiraApiError(e))
            throw exitError(
              1,
              `could not reply to comment ${parent} on ${key}: ${errorMessagesOf(e).join("; ")}`,
            )
          throw e
        }
      },
    )

  comment
    .command("edit <key> <commentId> <text>")
    .description("edit a comment; '-' reads stdin")
    .addHelpText("after", MARKDOWN_HELP)
    .action(async (key: string, commentId: string, text: string) => {
      await context().client.updateComment(
        key,
        commentId,
        await toAdf(readBody(text)),
      )
      process.stderr.write(`comment ${commentId} on ${key} updated\n`)
    })

  comment
    .command("delete <key> <commentId>")
    .description("delete a comment")
    .option("--yes", "skip the confirmation")
    .action(
      async (key: string, commentId: string, options: { yes?: boolean }) => {
        await confirmDestructive(
          `delete comment ${commentId} on ${key}`,
          options,
        )
        await context().client.deleteComment(key, commentId)
        process.stderr.write(`deleted comment ${commentId} on ${key}\n`)
      },
    )

  const watch = issue.command("watch").description("watchers")

  watch
    .command("list <key>")
    .alias("ls")
    .description("who is watching an issue")
    .action(async (key: string) => {
      const { watchers } = await context().client.getWatchers(key)
      process.stdout.write(
        `${table(watchers, [
          { header: "ACCOUNT ID", value: (w) => w.accountId },
          { header: "NAME", value: (w) => w.displayName },
        ])}\n`,
      )
    })

  watch
    .command("add <key> [who]")
    .description("watch an issue, yourself by default")
    .action(async (key: string, who = "me") => {
      const accountId = await resolveAccountId(who)
      if (!accountId) throw exitError(2, "cannot add 'none' as a watcher")
      await context().client.addWatcher(key, accountId)
      process.stderr.write(`watching ${key}\n`)
    })

  watch
    .command("remove <key> [who]")
    .description("stop watching an issue")
    .action(async (key: string, who = "me") => {
      const accountId = await resolveAccountId(who)
      if (!accountId) throw exitError(2, "cannot remove 'none' as a watcher")
      await context().client.removeWatcher(key, accountId)
      process.stderr.write(`no longer watching ${key}\n`)
    })

  const worklog = issue.command("worklog").description("time tracking")

  worklog
    .command("list <key>")
    .alias("ls")
    .description("work logged on an issue")
    .option("--json", "emit JSON")
    .action(async (key: string, options: { json?: boolean }) => {
      const { worklogs } = await context().client.getWorklogs(key)
      if (options.json) return printJson(worklogs)
      process.stdout.write(
        `${table(worklogs, [
          { header: "WHEN", value: (w) => w.started?.slice(0, 10) ?? "—" },
          { header: "WHO", value: (w) => w.author?.displayName ?? "—" },
          { header: "SPENT", value: (w) => w.timeSpent ?? "—" },
        ])}\n`,
      )
    })

  worklog
    .command("add <key> <timeSpent>")
    .description("log work, e.g. '2h 30m'")
    .option("-b, --body <text>", "what you did")
    .addHelpText("after", MARKDOWN_HELP)
    .action(
      async (key: string, timeSpent: string, options: { body?: string }) => {
        await context().client.addWorklog(key, {
          timeSpent,
          ...(options.body ? { comment: await toAdf(options.body) } : {}),
        })
        process.stderr.write(`logged ${timeSpent} on ${key}\n`)
      },
    )

  worklog
    .command("edit <key> <worklogId>")
    .description("change logged work")
    .option("--time <timeSpent>", "new time spent, e.g. '1h 30m'")
    .option("-b, --body <text>", "what you did; '-' reads stdin")
    .option(
      "--started <datetime>",
      "start time, e.g. 2026-10-27T09:00:00.000+0000",
    )
    .addHelpText("after", MARKDOWN_HELP)
    .action(
      async (
        key: string,
        worklogId: string,
        options: { time?: string; body?: string; started?: string },
      ) => {
        if (!options.time && !options.body && !options.started)
          throw exitError(2, "nothing to change — pass at least one option")

        await context().client.updateWorklog(key, worklogId, {
          ...(options.time ? { timeSpent: options.time } : {}),
          ...(options.body
            ? { comment: await toAdf(readBody(options.body)) }
            : {}),
          ...(options.started ? { started: options.started } : {}),
        })
        process.stderr.write(`worklog ${worklogId} on ${key} updated\n`)
      },
    )

  worklog
    .command("delete <key> <worklogId>")
    .description("delete logged work")
    .option("--yes", "skip the confirmation")
    .action(
      async (key: string, worklogId: string, options: { yes?: boolean }) => {
        await confirmDestructive(
          `delete worklog ${worklogId} on ${key}`,
          options,
        )
        await context().client.deleteWorklog(key, worklogId)
        process.stderr.write(`deleted worklog ${worklogId} on ${key}\n`)
      },
    )

  const remotelink = issue
    .command("remotelink")
    .description("links to pages outside Jira")

  remotelink
    .command("list <key>")
    .alias("ls")
    .description("remote links on an issue")
    .option("--json", "emit JSON")
    .action(async (key: string, options: { json?: boolean }) => {
      const links = await context().client.getRemoteLinks(key)
      if (options.json) return printJson(links)
      if (links.length === 0) {
        process.stderr.write(`${key} has no remote links\n`)
        return
      }
      process.stdout.write(
        `${table(links, [
          { header: "ID", value: (l) => String(l.id) },
          { header: "TITLE", value: (l) => l.object.title },
          { header: "URL", value: (l) => l.object.url },
        ])}\n`,
      )
    })

  remotelink
    .command("add <key> <url>")
    .description("link a url to an issue; re-adding the same url is a no-op")
    .option("--title <text>", "link title, defaulting to the url")
    .action(async (key: string, url: string, options: { title?: string }) => {
      // globalId is the url itself, so Jira treats a re-add of the same
      // url as the same link rather than a growing pile of duplicates.
      await context().client.createRemoteLink(key, {
        url,
        title: options.title ?? url,
        globalId: url,
      })
      process.stderr.write(`linked ${url} to ${key}\n`)
    })

  remotelink
    .command("remove <key> <linkId>")
    .description("remove a remote link")
    .option("--yes", "skip the confirmation")
    .action(async (key: string, linkId: string, options: { yes?: boolean }) => {
      await confirmDestructive(
        `remove remote link ${linkId} from ${key}`,
        options,
      )
      await context().client.deleteRemoteLink(key, linkId)
      process.stderr.write(`removed remote link ${linkId} from ${key}\n`)
    })

  issue
    .command("rank <keys...>")
    .description(
      "order issues before or after another issue, or at the top of a JQL scope",
    )
    .option("--before <key>", "place the issues before this one")
    .option("--after <key>", "place the issues after this one")
    .option("--top", "rank at the top of the JQL scope (requires --jql)")
    .option("--jql <jql>", "JQL scope for --top")
    .action(
      async (
        keys: string[],
        options: {
          before?: string
          after?: string
          top?: boolean
          jql?: string
        },
      ) => {
        const position = rankPosition(options)
        if (!("top" in position)) {
          await context().client.rankIssues(keys, position)
          const anchor = "before" in position ? position.before : position.after
          process.stderr.write(
            `ranked ${keys.join(", ")} ${
              "before" in position ? "before" : "after"
            } ${anchor}\n`,
          )
          return
        }
        // The scope is searched by rank, since the anchor must be the top of
        // it by that same order; a foreign ORDER BY's first result would not
        // be the top by rank.
        const jql = position.jql.trim()
        const orderByMatch = jql.match(/\bORDER\s+BY\s+(.+)$/i)
        if (orderByMatch && !/^Rank(\s+ASC)?$/i.test(orderByMatch[1].trim()))
          throw exitError(
            1,
            `foreign ORDER BY is not supported with --top: '${orderByMatch[1].trim()}'. Remove it, or use ORDER BY Rank ASC`,
          )
        position.jql = orderByMatch ? jql : `${jql} ORDER BY Rank ASC`

        const ctx = context()
        const issues = await ctx.client.searchIssues(position.jql, {
          limit: keys.length + 1,
        })
        if (issues.length === 0)
          throw exitError(1, `no issues match: ${position.jql}`)

        // The scope's first keys.length results being exactly our keys is
        // the wanted order, so ranking would send a no-op. The anchor is the
        // first result outside the keys, which also keeps a key from ever
        // being ranked before itself. Keys are compared case-insensitively,
        // as Jira issue keys are.
        const wanted = keys.map((k) => k.toLowerCase())
        const alreadyTop =
          issues.length >= keys.length &&
          issues
            .slice(0, keys.length)
            .every((issue, index) => issue.key.toLowerCase() === wanted[index])
        const anchor = alreadyTop
          ? undefined
          : issues.find((i) => !wanted.includes(i.key.toLowerCase()))
        if (!anchor) {
          process.stderr.write(
            alreadyTop
              ? "issues already at the top in order\n"
              : "no issue outside the given keys in the scope to rank against\n",
          )
          return
        }
        await ctx.client.rankIssues(keys, { before: anchor.key })
        process.stderr.write(`ranked ${keys.join(", ")} before ${anchor.key}\n`)
      },
    )

  const link = issue
    .command("link")
    .description("link two issues, e.g. jira issue link ABC-1 Blocks ABC-2")

  link
    .command("list <key>")
    .alias("ls")
    .description("links on an issue")
    .option("--json", "emit JSON")
    .action(async (key: string, options: { json?: boolean }) => {
      const ctx = context()
      const found = await ctx.client.getIssue(key)
      const links = flattenIssueLinks(found)
      if (options.json) return printJson(links)
      if (links.length === 0) {
        process.stderr.write(`${key} has no links\n`)
        return
      }
      process.stdout.write(
        `${table(links, [
          { header: "DIR", value: (l) => l.direction },
          { header: "TYPE", value: (l) => l.type },
          { header: "KEY", value: (l) => l.key },
          { header: "STATUS", value: (l) => l.status },
          { header: "SUMMARY", value: (l) => truncate(l.summary, 40) },
        ])}\n`,
      )
    })

  link
    .command("remove <key> <target>")
    .alias("rm")
    .description("remove a link, by the other issue's key or the link's ID")
    .option("--type <name>", "which link, when several join the two issues")
    .option("--yes", "skip the confirmation")
    .action(
      async (
        key: string,
        target: string,
        options: { type?: string; yes?: boolean },
      ) => {
        const ctx = context()
        const found = await ctx.client.getIssue(key)
        const link = pickLink(
          (found.fields as { issuelinks?: JiraIssueLink[] }).issuelinks ?? [],
          key,
          target,
          options.type,
        )
        const other = link.outwardIssue?.key ?? link.inwardIssue?.key ?? "?"
        await confirmDestructive(
          `remove the ${link.type.name} link between ${key} and ${other}`,
          options,
        )
        try {
          await ctx.client.request(
            `/rest/api/3/issueLink/${encodeURIComponent(link.id)}`,
            { method: "DELETE" },
          )
        } catch (error) {
          throw explainRefusal(
            error,
            `removing the link between ${key} and ${other}`,
            "Link issues on at least one of the two projects, and Browse projects on both",
          )
        }
        process.stderr.write(
          `removed ${link.type.name} link ${key} ↔ ${other}\n`,
        )
      },
    )

  link
    .argument("<inward>")
    .argument("<type>")
    .argument("<outward>")
    .action(async (inward: string, type: string, outward: string) => {
      await context().client.linkIssues(type, inward, outward)
      process.stderr.write(`linked ${inward} ${type} ${outward}\n`)
    })

  issue
    .command("history <key>")
    .description("what changed on an issue and when")
    .option("--json", "emit JSON")
    .action(async (key: string, options: { json?: boolean }) => {
      const ctx = context()
      const { values } = await ctx.client.getChangelog(key)
      if (options.json) return printJson(values)
      process.stdout.write(
        `${values
          .flatMap((entry) =>
            (entry.items ?? []).map(
              (item) =>
                `${ctx.out.dim(entry.created?.slice(0, 10) ?? "—")}  ${
                  entry.author?.displayName ?? "unknown"
                }  ${item.field}: ${item.fromString ?? "—"} → ${item.toString ?? "—"}`,
            ),
          )
          .join("\n")}\n`,
      )
    })
}
