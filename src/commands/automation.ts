import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import type { Command } from "commander"
import { isJiraApiError, type JiraClient } from "@kud/jira"
import { table } from "../output/format.js"
import {
  context,
  exitError,
  printJson,
  warnIfTruncated,
  type Context,
} from "./context.js"
import { readProjectAutomationUrl } from "./automation-ui.js"
import { refuse } from "./fallback.js"
import { adminPermissions, type AdminPermissions } from "./permissions.js"

/**
 * Automation lives outside Jira's own REST tree, behind one of two hosts the
 * docs give as equivalent for an API token: the site's gateway, or
 * api.atlassian.com. The site is the default because it needs nothing beyond
 * the base URL already configured; `api` is there for networks that only
 * allow the central host.
 * https://developer.atlassian.com/cloud/automation/api/base-paths/
 */
export type AutomationHost = "site" | "api"

const HOSTS = new Set<AutomationHost>(["site", "api"])

export const automationHost = (
  flag: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): AutomationHost => {
  const raw = (flag ?? env["ATLASSIAN_AUTOMATION_HOST"] ?? "site").toLowerCase()
  if (!HOSTS.has(raw as AutomationHost))
    throw exitError(2, `unknown automation host '${raw}' — use 'site' or 'api'`)
  return raw as AutomationHost
}

export const automationBase = (
  host: AutomationHost,
  baseUrl: string,
  cloudId: string,
): string =>
  host === "api"
    ? `https://api.atlassian.com/automation/public/jira/${cloudId}/rest/v1`
    : `${baseUrl}/gateway/api/automation/public/jira/${cloudId}/rest/v1`

const resolveCloudId = async (
  client: JiraClient,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> => {
  const fromEnv = env["ATLASSIAN_CLOUD_ID"]
  if (fromEnv) return fromEnv
  const tenant = await client.request<{ cloudId?: string }>(
    "/_edge/tenant_info",
  )
  if (!tenant?.cloudId)
    throw exitError(
      1,
      "could not read this site's cloud ID from /_edge/tenant_info — set ATLASSIAN_CLOUD_ID",
    )
  return tenant.cloudId
}

/**
 * Jira answers a missing permission here with a bare 403 and no body, so the
 * raw error says nothing a person can act on. The probe that shaped this: a
 * classic token authenticates on both hosts (manual-rule search answers), yet
 * rule management refuses a project admin even when the search is scoped to
 * that very project. What is missing is the global permission, not the token.
 */
/** What a 403 needs to offer a way out: the project, and the command refused. */
export type AutomationFallback = {
  project?: string
  command?: string
  open?: boolean
}

export const explainAuthFailure = (
  error: unknown,
  permissions?: AdminPermissions,
  uiUrl?: string,
  fallback: AutomationFallback = {},
): unknown => {
  if (!isJiraApiError(error)) return error
  if (error.status === 401)
    return exitError(
      4,
      "Jira rejected the credentials for the Automation API.\n" +
        "ATLASSIAN_API_TOKEN must be a classic API token (basic auth with ATLASSIAN_USER_EMAIL) —\n" +
        "the rule management API is closed to OAuth 2.0 and Forge apps.\n" +
        "  id.atlassian.com/manage-profile/security/api-tokens",
    )
  if (error.status !== 403) return error
  const detail =
    `Automation API refused ${error.method} (403).\n` +
    "Managing automation rules needs the Jira administrator global permission\n" +
    "(Administer Jira) on the account behind ATLASSIAN_API_TOKEN; project admin is not enough,\n" +
    "even for rules scoped to that project. Ask a Jira admin to grant it, or to run the command.\n" +
    webUiHint(permissions)
  // With no project there is no page to point at, so the explanation stands
  // alone, as it did before the fallback.
  if (!fallback.project)
    return exitError(
      4,
      detail +
        (fallback.open
          ? "\n(--open: no web page is known without a project; pass --project <KEY>)"
          : ""),
    )
  return refuse(
    4,
    {
      kind: "permission",
      action: "Managing automation rules",
      object: `project ${fallback.project}`,
      url: uiUrl,
      permission: "the Administer Jira global permission",
      why: "manage automation rules through the Automation REST API, which project admin does not cover",
      command: fallback.command,
      detail,
    },
    fallback.open,
  )
}

/**
 * The web UI is the route a project admin still has, so the 403 says whether
 * this account is one, and for a known project, where to go. Atlassian
 * documents the path through the menus, not a URL for a project's automation
 * page; a project admin kept asking for the link anyway, so the URL is now
 * derived from the project's type and style (projectAutomationUrl). It is
 * not verified against every site, which is why the menu path stays next to
 * it as the fallback, and why a failed project read drops the URL rather
 * than guessing one.
 * https://support.atlassian.com/automation/kb/guide-explaining-how-automation-administration-permissions-work/
 */
export const webUiHint = (permissions?: AdminPermissions): string => {
  const restriction =
    "unless a Jira admin has turned off 'Allow project administrators to manage project rules'."
  if (!permissions)
    return "A project admin can still create and edit that project's rules in the Jira web UI."
  if (permissions.globalAdmin)
    return (
      "Jira reports this account as a Jira administrator, so the token is the likelier problem:\n" +
      "check ATLASSIAN_API_TOKEN belongs to ATLASSIAN_USER_EMAIL."
    )
  if (permissions.project)
    return permissions.projectAdmin
      ? `This account is a project admin on ${permissions.project}, so it can manage ${permissions.project}'s rules in the\n` +
          `Jira web UI (Project settings > Automation), ${restriction}`
      : `This account is not a project admin on ${permissions.project} either, so the web UI will refuse it too.`
  return permissions.projectAdmin
    ? "This account is a project admin on at least one project, so it can manage that project's rules\n" +
        `in the Jira web UI (Project settings > Automation), ${restriction}\n` +
        "Check a given project with: jira whoami --permissions --project <KEY>"
    : "This account is not a project admin anywhere either, so the web UI will refuse it too."
}

/** A failed probe must never hide the 403 it was meant to explain. */
const probePermissions = async (
  client: JiraClient,
  project?: string,
): Promise<AdminPermissions | undefined> => {
  try {
    return await adminPermissions(client, project)
  } catch {
    return undefined
  }
}

type Automation = {
  ctx: Context
  cloudId: string
  call: <T>(path: string, init?: RequestInit) => Promise<T>
}

const automation = async (
  hostFlag: string | undefined,
  fallback: AutomationFallback = {},
): Promise<Automation> => {
  const { project } = fallback
  const host = automationHost(hostFlag)
  const ctx = context()
  const cloudId = await resolveCloudId(ctx.client)
  const base = automationBase(host, ctx.config.baseUrl, cloudId)
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    try {
      return await ctx.client.request<T>(`${base}${path}`, init)
    } catch (error) {
      const permissions =
        isJiraApiError(error) && error.status === 403
          ? await probePermissions(ctx.client, project)
          : undefined
      // The page is offered unless the account is known not to be able to
      // use it: a Jira admin is refused for another reason, and an account
      // that is not a project admin would be refused there too.
      const uiUrl =
        project &&
        permissions?.globalAdmin !== true &&
        permissions?.projectAdmin !== false
          ? await readProjectAutomationUrl(
              ctx.client,
              ctx.config.baseUrl,
              project,
            )
          : undefined
      throw explainAuthFailure(error, permissions, uiUrl, fallback)
    }
  }
  return { ctx, cloudId, call }
}

type RuleState = "ENABLED" | "DISABLED"

type RuleSummary = {
  uuid: string
  name: string
  state: RuleState | string
  ruleScopeARIs?: string[]
  labels?: string[]
  updated?: number
}

type RuleSummaryPage = {
  data?: RuleSummary[]
  links?: { next?: string }
}

/**
 * `links.next` used to be an absolute URL and is now only the query string
 * (changelog, August 2025). Reading the cursor out of either keeps both shapes
 * working without caring which this site returns.
 */
export const nextCursor = (next: string | undefined): string | undefined => {
  if (!next) return undefined
  const query = next.includes("?") ? next.slice(next.indexOf("?")) : next
  return new URLSearchParams(query).get("cursor") ?? undefined
}

export const projectAri = (cloudId: string, projectId: string): string =>
  `ari:cloud:jira:${cloudId}:project/${projectId}`

/** The API wants `{ rule, connections? }`; a bare rule is wrapped. */
export const rulePayload = (raw: unknown, file: string): object => {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw exitError(1, `${file}: expected a JSON object holding a rule`)
  return "rule" in raw ? raw : { rule: raw }
}

const readRuleFile = (file: string): object => {
  const text =
    file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8")
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw exitError(
      1,
      `${file}: not valid JSON — ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  return rulePayload(parsed, file)
}

const STATES = new Set(["ENABLED", "DISABLED"])

/**
 * Keys sorted at every depth, two-space indent, trailing newline: the same
 * rule exported twice is byte-identical, so a diff in git is a change to the
 * rule and never an artefact of the order Jira happened to serialise it in.
 * Array order is kept, because in a rule it is meaning (the component chain).
 */
export const stableJson = (value: unknown): string => {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort)
    if (v === null || typeof v !== "object") return v
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
    )
  }
  return `${JSON.stringify(sort(value), null, 2)}\n`
}

/**
 * The rule endpoints take a UUID, and nothing here is known to turn a numeric
 * rule ID into one, so point at `list` instead of guessing at a lookup.
 */
const requireRuleUuid = (ref: string): string => {
  if (/^\d+$/.test(ref))
    throw exitError(
      1,
      `'${ref}' is a numeric rule ID; the Automation API takes the rule's UUID — find it with: jira automation list`,
    )
  return ref
}

type HostOption = { host?: string; open?: boolean; project?: string }

const OPEN_HELP =
  "if Jira refuses, open the project's automation page in a browser (needs --project)"

const hostOption = (command: Command): Command =>
  command
    .option(
      "--host <site|api>",
      "where to reach the Automation API: the site gateway, or api.atlassian.com (env: ATLASSIAN_AUTOMATION_HOST)",
    )
    .option("--open", OPEN_HELP)

/**
 * A rule's own project is unknown until it is read, and a refused read
 * cannot tell it, so the commands on one rule take it as an option, used
 * only to point a refusal at the right page.
 */
const projectOption = (command: Command): Command =>
  command.option(
    "-p, --project <key>",
    "the rule's project, so a refusal can link its automation page",
  )

const setState = (
  automationCommand: Command,
  name: "enable" | "disable",
  state: RuleState,
): void => {
  hostOption(
    projectOption(
      automationCommand.command(`${name} <uuid>`).description(`${name} a rule`),
    ),
  ).action(async (uuid: string, options: HostOption) => {
    const { call } = await automation(options.host, {
      project: options.project,
      command: `jira automation ${name} ${uuid}`,
      open: options.open,
    })
    await call(`/rule/${encodeURIComponent(uuid)}/state`, {
      method: "PUT",
      body: JSON.stringify({ value: state }),
    })
    process.stderr.write(`${name}d ${uuid}\n`)
  })
}

export const registerAutomationCommands = (program: Command): void => {
  const automationCommand = program
    .command("automation")
    .description("list, read, export, create and switch Jira Automation rules")
    .addHelpText(
      "after",
      `
Needs the Jira administrator global permission on the account behind
ATLASSIAN_API_TOKEN (a classic API token). Project admin is not enough.

Examples:
  jira automation list --project SHOP
  jira automation get 0192e5ac-0e25-71de-ba7b-d972e6a2049a > rule.json
  jira automation export 0192e5ac-0e25-71de-ba7b-d972e6a2049a -o rules/close-stale.json
  jira automation update 0192e5ac-0e25-71de-ba7b-d972e6a2049a --file rule.json
  jira automation disable 0192e5ac-0e25-71de-ba7b-d972e6a2049a
`,
    )

  hostOption(
    automationCommand
      .command("list")
      .description("list rules, optionally only those scoped to a project")
      .option("-p, --project <key>", "only rules scoped to this project")
      .option("--state <state>", "ENABLED or DISABLED (any case)")
      .option("-n, --limit <n>", "maximum rules to return", "100")
      .option("--json", "emit JSON"),
  ).action(
    async (
      options: HostOption & {
        project?: string
        state?: string
        limit: string
        json?: boolean
      },
    ) => {
      const limit = Number(options.limit)
      if (!Number.isInteger(limit) || limit < 1)
        throw exitError(1, `--limit must be a positive whole number`)
      const state = options.state?.toUpperCase()
      if (state && !STATES.has(state))
        throw exitError(1, `--state must be ENABLED or DISABLED`)

      const { ctx, cloudId, call } = await automation(options.host, {
        project: options.project,
        command: `jira automation list${options.project ? ` --project ${options.project}` : ""}`,
        open: options.open,
      })

      let scope: string | undefined
      if (options.project) {
        const project = await ctx.client.request<{ id: string }>(
          `/rest/api/3/project/${encodeURIComponent(options.project)}`,
        )
        scope = projectAri(cloudId, project.id)
      }

      const rules: RuleSummary[] = []
      let cursor: string | undefined
      do {
        // Pages of 100 at most, and only the remainder on the last one, so
        // the result never overshoots --limit.
        const page = await call<RuleSummaryPage>("/rule/summary", {
          method: "POST",
          body: JSON.stringify({
            limit: Math.min(100, limit - rules.length),
            ...(scope ? { scope } : {}),
            ...(state ? { state } : {}),
            ...(cursor ? { cursor } : {}),
          }),
        })
        rules.push(...(page?.data ?? []))
        cursor = nextCursor(page?.links?.next)
      } while (cursor && rules.length < limit)

      if (options.json) {
        printJson(rules)
        warnIfTruncated(rules.length, limit, { exitCode: true })
        return
      }
      if (rules.length === 0) {
        process.stderr.write("no rules match\n")
        return
      }
      process.stdout.write(
        `${table(rules, [
          { header: "UUID", value: (r) => r.uuid },
          { header: "STATE", value: (r) => r.state },
          { header: "NAME", value: (r) => r.name },
        ])}\n`,
      )
      warnIfTruncated(rules.length, limit, { exitCode: false })
    },
  )

  const redactOption = (command: Command): Command =>
    command.option(
      "--redact",
      "redact sensitive fields such as secrets in web requests",
    )

  const fetchRule = async (
    ref: string,
    command: string,
    options: HostOption & { redact?: boolean },
  ): Promise<unknown> => {
    const uuid = requireRuleUuid(ref)
    const { call } = await automation(options.host, {
      project: options.project,
      command: `jira automation ${command} ${uuid}`,
      open: options.open,
    })
    const query = options.redact ? "?redactSensitiveFields=true" : ""
    return call(`/rule/${encodeURIComponent(uuid)}${query}`)
  }

  hostOption(
    projectOption(
      redactOption(
        automationCommand
          .command("get <uuid>")
          .description("print a rule's full configuration as JSON")
          .option("--json", "emit JSON (the only output; kept for symmetry)"),
      ),
    ),
  ).action(async (ref: string, options: HostOption & { redact?: boolean }) => {
    printJson(await fetchRule(ref, "get", options))
  })

  hostOption(
    projectOption(
      redactOption(
        automationCommand
          .command("export <uuid>")
          .description(
            "write a rule as stable JSON with sorted keys, fit for git",
          )
          .option(
            "-o, --output <path>",
            "destination path, or '-' for stdout (the default)",
          ),
      ),
    ),
  ).action(
    async (
      ref: string,
      options: HostOption & { redact?: boolean; output?: string },
    ) => {
      const text = stableJson(await fetchRule(ref, "export", options))
      if (!options.output || options.output === "-") {
        process.stdout.write(text)
        return
      }
      mkdirSync(dirname(options.output), { recursive: true })
      writeFileSync(options.output, text)
      process.stderr.write(`exported ${ref} to ${options.output}\n`)
    },
  )

  hostOption(
    projectOption(
      automationCommand
        .command("create")
        .description("create a rule from a JSON file (the shape `get` prints)")
        .requiredOption("-f, --file <path>", "rule JSON, or - for stdin"),
    ),
  ).action(async (options: HostOption & { file: string }) => {
    const body = readRuleFile(options.file)
    const { call } = await automation(options.host, {
      project: options.project,
      command: `jira automation create --file ${options.file}`,
      open: options.open,
    })
    const created = await call<{ ruleUuid?: string }>("/rule", {
      method: "POST",
      body: JSON.stringify(body),
    })
    process.stdout.write(`${created?.ruleUuid ?? ""}\n`)
  })

  hostOption(
    projectOption(
      automationCommand
        .command("update <uuid>")
        .description(
          "replace a rule with the JSON in a file (the shape `get` prints)",
        )
        .requiredOption("-f, --file <path>", "rule JSON, or - for stdin"),
    ),
  ).action(async (uuid: string, options: HostOption & { file: string }) => {
    const body = readRuleFile(options.file)
    const { call } = await automation(options.host, {
      project: options.project,
      command: `jira automation update ${uuid} --file ${options.file}`,
      open: options.open,
    })
    await call(`/rule/${encodeURIComponent(uuid)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    })
    process.stderr.write(`updated ${uuid}\n`)
  })

  setState(automationCommand, "enable", "ENABLED")
  setState(automationCommand, "disable", "DISABLED")
}
