import type { JiraUser } from "@kud/jira"
import { describe, expect, it, vi } from "vitest"
import { isExitError } from "./context.js"
import { toAdf } from "./markdown.js"

const ADA = "557058:f58131cb-b67d-43c7-b30d-6b58d40bd077"
const ADA_TOO = "5b10ac8d82e05b22cc7d4ef5"

const user = (
  displayName: string,
  accountId: string,
  extra: Partial<JiraUser> = {},
) => ({ displayName, accountId, active: true, ...extra }) as JiraUser

/** A user search that answers from a fixed directory, as Jira would: fuzzy, by substring. */
const ctxWith = (directory: JiraUser[]) => {
  const searchUsers = vi.fn(async (query: string) =>
    directory.filter((u) =>
      `${u.displayName} ${u.emailAddress ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase().split(" ")[0] ?? ""),
    ),
  )
  return {
    searchUsers,
    ctx: {
      client: { searchUsers },
      config: { baseUrl: "https://acme.example" },
    },
  }
}

const mentionsOf = (doc: unknown): unknown[] =>
  JSON.stringify(doc)
    .match(/\{"type":"mention","attrs":\{[^}]*\}\}/g)
    ?.map((s) => JSON.parse(s)) ?? []

const failure = async (p: Promise<unknown>): Promise<Error> => {
  try {
    await p
  } catch (e) {
    return e as Error
  }
  throw new Error("expected a failure")
}

describe("toAdf mentions", () => {
  it("resolves @[Display Name] to the one exact, active match", async () => {
    const { ctx, searchUsers } = ctxWith([
      user("Ada Lovelace", ADA, { emailAddress: "ada@acme.example" }),
      user("Ada Byron", ADA_TOO),
    ])

    const doc = await toAdf("Over to you, @[Ada Lovelace]", ctx)

    expect(searchUsers).toHaveBeenCalledWith("Ada Lovelace")
    expect(mentionsOf(doc)).toEqual([
      { type: "mention", attrs: { id: ADA, text: "@Ada Lovelace" } },
    ])
  })

  it("resolves by email too", async () => {
    const { ctx } = ctxWith([
      user("Ada Lovelace", ADA, { emailAddress: "ada@acme.example" }),
    ])

    expect(mentionsOf(await toAdf("@[ada@acme.example]", ctx))).toEqual([
      { type: "mention", attrs: { id: ADA, text: "@Ada Lovelace" } },
    ])
  })

  it("looks each name up once, however often it appears", async () => {
    const { ctx, searchUsers } = ctxWith([user("Ada Lovelace", ADA)])

    await toAdf("@[Ada Lovelace] and again @[Ada Lovelace]", ctx)

    expect(searchUsers).toHaveBeenCalledTimes(1)
  })

  it("takes @[accountId] literally, with no search", async () => {
    const { ctx, searchUsers } = ctxWith([])

    expect(mentionsOf(await toAdf(`cc @[${ADA_TOO}]`, ctx))).toEqual([
      { type: "mention", attrs: { id: ADA_TOO } },
    ])
    expect(searchUsers).not.toHaveBeenCalled()
  })

  it("refuses an ambiguous name and lists every candidate with its id", async () => {
    const { ctx } = ctxWith([
      user("Ada Lovelace", ADA, { emailAddress: "ada@acme.example" }),
      user("Ada Lovelace", ADA_TOO),
    ])

    const error = await failure(toAdf("cc @[Ada Lovelace]", ctx))

    expect(isExitError(error)).toBe(true)
    expect(error.message).toContain("@[Ada Lovelace] matches 2 active people")
    expect(error.message).toContain(`@[${ADA}]`)
    expect(error.message).toContain(`@[${ADA_TOO}]`)
  })

  it("refuses a near-name rather than guessing", async () => {
    const { ctx } = ctxWith([user("Ada Byron", ADA_TOO)])

    const error = await failure(toAdf("cc @[Ada Lovelace]", ctx))

    expect(error.message).toContain("has no exact match among 1 result")
    expect(error.message).toContain(`Ada Byron  @[${ADA_TOO}]`)
  })

  it("refuses a name that matches nobody", async () => {
    const { ctx } = ctxWith([])

    expect((await failure(toAdf("@[Ada Lovelace]", ctx))).message).toContain(
      "@[Ada Lovelace] matches nobody",
    )
  })

  it("refuses an exact match whose account is inactive", async () => {
    const { ctx } = ctxWith([user("Ada Lovelace", ADA, { active: false })])

    expect((await failure(toAdf("@[Ada Lovelace]", ctx))).message).toContain(
      "matches only inactive accounts",
    )
  })

  it("leaves a code span, an email and a package name alone, with no search", async () => {
    const { ctx, searchUsers } = ctxWith([user("Ada Lovelace", ADA)])

    const doc = await toAdf(
      "run `@[Ada Lovelace]`, mail ada@acme.example, install @kud/jira",
      ctx,
    )

    expect(mentionsOf(doc)).toEqual([])
    expect(searchUsers).not.toHaveBeenCalled()
  })
})
