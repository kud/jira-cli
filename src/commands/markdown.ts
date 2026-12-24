import {
  markdownToAdf,
  mentionNames,
  type JiraClient,
  type JiraComment,
  type JiraUser,
  type MentionTarget,
} from "@kud/jira"
import { context, exitError } from "./context.js"

/** Shown under every command that takes Markdown. */
export const MARKDOWN_HELP = `
Markdown: paragraphs, headings, lists, task lists, tables, fenced code,
**bold**, \`code\`, links, bare URLs, owner/repo#N and issue keys.

Mentions notify the person; only the bracketed form counts:
  @[Ada Lovelace]               a display name or email, looked up in Jira
  @[5b10ac8d82e05b22cc7d4ef5]   an account id, used as is
A bare @word, an email or a @scope/package stays text, as does a mention in
\`code\`. A name that matches nobody, or more than one active person, is an
error listing the candidates; retry with their @[accountId].
`

/** Shown under `comment add`, after the Markdown help. */
export const REPLY_HELP = `
--reply-to <commentId> posts the comment as a threaded reply. Atlassian does
not document this (it sends "parentId", absent from the REST v3 Comment
schema); it was observed working on a live Jira Cloud site, so treat it as
behaviour that may change. A rejected reply shows Jira's own error.
`

/**
 * \`↳ reply to <id>\` under a comment's header, when Jira returned a parent.
 * The field is undocumented, so most comments will carry none and get no line.
 */
export const replyLine = (
  comment: JiraComment,
  dim: (s: string) => string,
): string[] =>
  comment.parentId !== undefined && comment.parentId !== null
    ? [dim(`↳ reply to ${comment.parentId}`)]
    : []

type MarkdownContext = {
  client: Pick<JiraClient, "searchUsers">
  config: { baseUrl: string }
}

const fold = (s: string | undefined): string | undefined =>
  s?.replace(/\s+/gu, " ").trim().toLowerCase()

const candidateLine = (u: JiraUser): string =>
  `  ${u.displayName}${u.emailAddress ? `  ${u.emailAddress}` : ""}  @[${u.accountId}]${
    u.active === false ? "  (inactive)" : ""
  }`

/**
 * One `@[Display Name]` to one person. Jira's user search is fuzzy, so only
 * an exact (case- and whitespace-folded) match on the display name or email,
 * active and unique, is taken; anything else fails with the candidates in the
 * message, so the error alone is enough to retry with an account id.
 */
const resolveMention = async (
  name: string,
  ctx: MarkdownContext,
): Promise<MentionTarget> => {
  const candidates = await ctx.client.searchUsers(name)
  const wanted = fold(name)
  const exact = candidates.filter(
    (u) => fold(u.displayName) === wanted || fold(u.emailAddress) === wanted,
  )
  const active = exact.filter((u) => u.active !== false)
  const [only] = active
  if (active.length === 1 && only)
    return { id: only.accountId, text: `@${only.displayName}` }

  const reason =
    candidates.length === 0
      ? "matches nobody"
      : active.length > 1
        ? `matches ${active.length} active people`
        : exact.length > 0
          ? "matches only inactive accounts"
          : `has no exact match among ${candidates.length} result${candidates.length === 1 ? "" : "s"}`
  throw exitError(
    1,
    [
      `mention @[${name}] ${reason}${candidates.length ? ":" : ""}`,
      ...candidates.map(candidateLine),
      "write the person as @[accountId] instead",
    ].join("\n"),
  )
}

/**
 * Markdown to ADF for anything sent to Jira: bare issue keys link to the
 * site, and every `@[Display Name]` is looked up first, all of them before
 * anything is sent, so one bad name fails the command with nothing written.
 * The core converter stays synchronous; the network lives here.
 */
export const toAdf = async (
  markdown: string,
  ctx: MarkdownContext = context(),
) => {
  const people = new Map<string, MentionTarget>()
  for (const name of mentionNames(markdown))
    people.set(name, await resolveMention(name, ctx))
  return markdownToAdf(markdown, {
    baseUrl: ctx.config.baseUrl,
    mention: (name) => people.get(name),
  })
}
