import { execFile } from "node:child_process"
import type { Command } from "commander"
import {
  adfToMarkdown,
  flattenIssueLinks,
  locateAttachments,
  type JiraIssue,
} from "@kud/jira"
import { table, truncate, type Column } from "../output/format.js"
import { replyLine } from "./markdown.js"
import {
  context,
  exitError,
  printJson,
  warnIfTruncated,
  type Context,
} from "./context.js"
import { registerBulkCommands } from "./bulk.js"
import { collect, resolveFields } from "./fields.js"
import { andJql, boardScope, splitOrderBy } from "./filter.js"
import {
  applyTransition,
  registerIssueWriteCommands,
  resolveTransition,
  TRANSITION_HINT,
} from "./issue-write.js"

import { buildJql, jqlEscape, type ListOptions as JqlOptions } from "@kud/jira"

type ListOptions = JqlOptions & {
  limit: string
  json?: boolean
  board?: string
  quickfilter?: string
}

const hasOwnFilters = (o: ListOptions): boolean =>
  !!(o.mine || o.assignee || o.project || o.status || o.label || o.sprint)

/**
 * With --board the board's own filter is the scope, so neither the default
 * project nor buildJql's "assigned to you" fallback applies. Other flags
 * narrow it; their generated ORDER BY is dropped so the board's order stands,
 * while an explicit --jql keeps its own.
 */
const listJql = async (ctx: Context, options: ListOptions): Promise<string> => {
  if (!options.board) {
    if (options.quickfilter)
      throw exitError(1, "--quickfilter needs --board <id>")
    return buildJql(options, ctx.config.defaultProject)
  }
  const scope = await boardScope(
    ctx.client.request,
    options.board,
    options.quickfilter,
  )
  const narrowed = options.jql
    ? options.jql
    : hasOwnFilters(options)
      ? splitOrderBy(buildJql(options, undefined)).where
      : ""
  return andJql([...scope, narrowed])
}

const issueColumns = (ctx: Context): Column<JiraIssue>[] => [
  { header: "KEY", value: (i) => i.key },
  { header: "STATUS", value: (i) => i.fields.status?.name ?? "—" },
  { header: "SUMMARY", value: (i) => truncate(i.fields.summary ?? "", 72) },
  {
    header: "ASSIGNEE",
    value: (i) => ctx.out.dim(i.fields.assignee?.displayName ?? "unassigned"),
  },
]

export const registerIssueCommands = (program: Command): void => {
  const issue = program.command("issue").description("work with issues")

  registerIssueWriteCommands(issue)
  registerBulkCommands(issue)

  issue
    .command("list")
    .alias("ls")
    .description("list issues matching the given filters")
    .option("-a, --assignee <who>", "assignee account id, email, or 'none'")
    .option("-m, --mine", "issues assigned to you")
    .option("-s, --status <status>", "status name, e.g. 'In Progress'")
    .option("-p, --project <key>", "project key")
    .option("--sprint <name>", "sprint name, or 'current' for open sprints")
    .option("-l, --label <label>", "label")
    .option("-q, --jql <jql>", "raw JQL, replacing all other filters (narrows --board)")
    .option("--board <id>", "issues in this board's filter")
    .option("--quickfilter <name>", "narrow --board by one of its quick filters")
    .option("-n, --limit <n>", "maximum issues to return", "50")
    .option("--json", "emit JSON")
    .action(async (options: ListOptions) => {
      const ctx = context()
      const jql = await listJql(ctx, options)
      const limit = Number(options.limit)
      const issues = await ctx.client.searchIssues(jql, { limit })

      if (options.json) {
        printJson(issues)
        warnIfTruncated(issues.length, limit, { exitCode: true })
        return
      }
      if (issues.length === 0) {
        // Jira answers a bad token by treating you as anonymous rather than by
        // failing, so `currentUser()` quietly matches nothing. Without this the
        // CLI reports an empty backlog to someone who is simply not logged in.
        const me = await ctx.client.getMe().catch(() => null)
        if (!me?.accountId)
          throw exitError(
            4,
            "not authenticated — check ATLASSIAN_USER_EMAIL and ATLASSIAN_API_TOKEN",
          )
        process.stderr.write(`no issues match: ${jql}\n`)
        return
      }
      process.stdout.write(`${table(issues, issueColumns(ctx))}\n`)
      warnIfTruncated(issues.length, limit, { exitCode: false })
    })

  issue
    .command("view <key>")
    .description("show one issue")
    .option("--json", "emit JSON")
    .option("--comments", "include comments")
    .option(
      "--fields <list>",
      "restrict the output to these fields, comma-separated",
    )
    .action(
      async (
        key: string,
        options: {
          json?: boolean
          comments?: boolean
          fields?: string
        },
      ) => {
        const ctx = context()
        const found = await ctx.client.getIssue(key)
        // Field names are Jira's own (`issuetype`, `issuelinks`), matched
        // case-insensitively; identity — key, summary, url — is not a field
        // and stays either way.
        const fields = options.fields
          ?.split(",")
          .map((f) => f.trim().toLowerCase())
          .filter(Boolean)
        const show = (field: string): boolean =>
          !fields || fields.includes(field.toLowerCase())

        if (options.json) {
          const chosen: Record<string, unknown> = fields
            ? Object.fromEntries(
                Object.entries(found.fields).filter(([k]) =>
                  fields.includes(k.toLowerCase()),
                ),
              )
            : { ...found.fields }
          if (show("issuelinks"))
            chosen["issuelinks"] = flattenIssueLinks(found)
          if (show("subtasks"))
            chosen["subtasks"] = found.fields.subtasks?.map((s) => ({
              key: s.key,
              summary: s.fields.summary,
              status: s.fields.status.name,
            }))
          return printJson({ ...found, fields: chosen })
        }

        const { bold, dim } = ctx.out
        const f = found.fields
        const lines = [
          `${bold(found.key)}  ${f.summary ?? ""}`,
          "",
          ...(show("parent") && f.parent
            ? [
                `${dim("parent")}    ${f.parent.key}  ${truncate(f.parent.fields?.summary ?? "", 60)}`,
              ]
            : []),
          ...(show("status")
            ? [`${dim("status")}    ${f.status?.name ?? "—"}`]
            : []),
          ...(show("issuetype")
            ? [`${dim("type")}      ${f.issuetype?.name ?? "—"}`]
            : []),
          ...(show("assignee")
            ? [`${dim("assignee")}  ${f.assignee?.displayName ?? "unassigned"}`]
            : []),
          ...(show("reporter")
            ? [`${dim("reporter")}  ${f.reporter?.displayName ?? "—"}`]
            : []),
          ...(show("labels") && f.labels?.length
            ? [`${dim("labels")}    ${f.labels.join(", ")}`]
            : []),
          ...ctx.client.customFields
            .filter((cf) => f[cf.id] != null && show(cf.id))
            .map((cf) => `${dim(cf.label.padEnd(9))} ${formatField(f[cf.id])}`),
          ...(fields
            ? []
            : [`${dim("url")}       ${issueUrl(ctx, found.key)}`]),
        ]

        const links = flattenIssueLinks(found)
        if (show("issuelinks") && links.length > 0) {
          lines.push(
            "",
            dim("─── links ───"),
            "",
            ...links.map(
              (l) =>
                `${l.direction.padEnd(7)} ${l.type.padEnd(12)} ${l.key}  ${dim(l.status.padEnd(12))} ${truncate(l.summary, 60)}`,
            ),
          )
        }

        const subtasks = f.subtasks
        if (show("subtasks") && subtasks?.length) {
          lines.push(
            "",
            dim("─── subtasks ───"),
            "",
            ...subtasks.map(
              (s) =>
                `${s.key}  ${dim(s.fields.status.name.padEnd(12))} ${truncate(s.fields.summary, 60)}`,
            ),
          )
        }

        const attachments = locateAttachments(found)
        const filenameOf = (id: string): string | undefined =>
          attachments.find((a) => a.id === id)?.filename

        if (!fields && attachments.length > 0) {
          lines.push(
            "",
            dim("─── attachments ───"),
            "",
            ...attachments.map(
              (a) => `${a.filename}  ${dim(`${a.mimeType}  ${a.id}`)}`,
            ),
            "",
            dim(`read one with: jira attachment read ${found.key} <filename>`),
          )
        }

        // Read by a person: mentions show the stored @Display Name, not the
        // @[accountId] round-trip form.
        const description = adfToMarkdown(f.description, filenameOf, {
          mentions: "text",
        })
        if (show("description") && description)
          lines.push("", dim("─── description ───"), "", description)

        if (
          options.comments &&
          show("comment") &&
          f.comment?.comments?.length
        ) {
          lines.push("", dim("─── comments ───"))
          for (const c of f.comment.comments) {
            lines.push(
              "",
              `${bold(c.author?.displayName ?? "unknown")} ${dim(c.created?.slice(0, 10) ?? "")}`,
              ...replyLine(c, dim),
              adfToMarkdown(c.body, filenameOf, { mentions: "text" }),
            )
          }
        }

        process.stdout.write(`${lines.join("\n")}\n`)
      },
    )

  issue
    .command("transition <key> [status]")
    .alias("move")
    .description("move an issue, or list available transitions")
    .option("--resolution <name>", "resolution to set as part of the move")
    .option("-c, --comment <text>", "comment to add with the move; '-' reads stdin")
    .option(
      "-f, --field <name=value>",
      "set a field the transition screen asks for, repeatable",
      collect,
      [] as string[],
    )
    .option("--json", "emit JSON")
    .action(
      async (
        key: string,
        status: string | undefined,
        options: {
          json?: boolean
          resolution?: string
          comment?: string
          field: string[]
        },
      ) => {
        const ctx = context()
        const { transitions } = await ctx.client.getTransitions(key)

        if (!status) {
          if (options.json) return printJson(transitions)
          process.stdout.write(
            `${table(transitions, [
              { header: "ID", value: (t) => t.id },
              {
                header: "NAME → TO",
                value: (t) => `${t.name} → ${t.to?.name ?? "—"}`,
              },
            ])}\n`,
          )
          process.stderr.write(TRANSITION_HINT + "\n")
          return
        }

        const match = resolveTransition(transitions, key, status)

        await applyTransition(ctx.client, key, match.id, {
          ...(options.resolution ? { resolution: options.resolution } : {}),
          ...(options.comment ? { comment: options.comment } : {}),
          fields: await resolveFields(ctx.client, options.field),
        })
        if (options.json) return printJson({ key, transition: match })
        process.stdout.write(`${key} → ${match.to?.name ?? match.name}\n`)
      },
    )

  issue
    .command("open <key>")
    .description("open an issue in the browser")
    .option("--print", "print the url instead of opening it")
    .action(async (key: string, options: { print?: boolean }) => {
      const ctx = context()
      const url = issueUrl(ctx, key)
      if (options.print) {
        process.stdout.write(`${url}\n`)
        return
      }
      const opener =
        process.platform === "darwin"
          ? "open"
          : process.platform === "win32"
            ? "start"
            : "xdg-open"
      execFile(opener, [url])
    })
}

const issueUrl = (ctx: Context, key: string): string =>
  `${ctx.config.baseUrl.replace(/\/$/, "")}/browse/${key}`

const formatField = (value: unknown): string => {
  if (value == null) return "—"
  if (typeof value === "object") {
    const o = value as Record<string, unknown>
    return String(
      o["value"] ?? o["name"] ?? o["displayName"] ?? JSON.stringify(value),
    )
  }
  return String(value)
}
