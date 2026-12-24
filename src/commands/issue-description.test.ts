import { Command } from "commander"
import type { JiraClient } from "@kud/jira"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { palette } from "../output/format.js"
import { registerIssueWriteCommands } from "./issue-write.js"

// Every description write path goes through the same markdown converter as
// comments; these pin the shapes that once landed as one flat paragraph.

let stdin = ""

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>()
  return {
    ...actual,
    readFileSync: ((path: unknown, ...rest: unknown[]) =>
      path === 0
        ? stdin
        : (actual.readFileSync as (...a: unknown[]) => unknown)(
            path,
            ...rest,
          )) as typeof actual.readFileSync,
  }
})

vi.mock("./context.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./context.js")>()
  return {
    ...actual,
    context: () => ({
      client: client as unknown as JiraClient,
      config: {
        baseUrl: "https://acme.atlassian.net",
        email: "user@acme.test",
        token: "unused",
        customFields: [],
      },
      out: palette(false),
    }),
  }
})

let client: Record<string, ReturnType<typeof vi.fn>>

vi.spyOn(process.stdout, "write").mockReturnValue(true)
vi.spyOn(process.stderr, "write").mockReturnValue(true)

beforeEach(() => {
  stdin = ""
  client = {
    getIssue: vi.fn(),
    updateIssue: vi.fn(),
    createIssue: vi.fn().mockResolvedValue({ id: "1", key: "SHOP-1234" }),
    addComment: vi.fn(),
  }
})

const parse = (args: string[]): Promise<unknown> => {
  const program = new Command()
  registerIssueWriteCommands(program.command("issue"))
  return program.parseAsync(["node", "jira", "issue", ...args])
}

type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[] }

const sentDescription = (): Node[] =>
  (
    client.updateIssue?.mock.calls[0]?.[1] as {
      description: { content: Node[] }
    }
  ).description.content

const GOAL = [
  {
    type: "heading",
    attrs: { level: 3 },
    content: [{ type: "text", text: "Goal" }],
  },
  { type: "paragraph", content: [{ type: "text", text: "Some text." }] },
]

describe("issue edit description markdown", () => {
  it("--body turns a heading with text under it into heading + paragraph", async () => {
    await parse(["edit", "SHOP-1234", "--body", "### Goal\nSome text.\n"])

    expect(sentDescription()).toEqual(GOAL)
  })

  it("--body - reads stdin through the same converter", async () => {
    stdin = "### Goal\nSome text.\n"

    await parse(["edit", "SHOP-1234", "--body", "-"])

    expect(sentDescription()).toEqual(GOAL)
  })

  it("keeps single newlines as hardBreaks, never raw text", async () => {
    await parse(["edit", "SHOP-1234", "--body", "one\ntwo"])

    expect(sentDescription()).toEqual([
      {
        type: "paragraph",
        content: [
          { type: "text", text: "one" },
          { type: "hardBreak" },
          { type: "text", text: "two" },
        ],
      },
    ])
  })

  it("turns a list into a bulletList", async () => {
    await parse(["edit", "SHOP-1234", "--body", "Steps:\n- one\n- two"])

    expect(sentDescription().map((n) => n.type)).toEqual([
      "paragraph",
      "bulletList",
    ])
  })

  it("keeps an emoji in a heading", async () => {
    await parse(["edit", "SHOP-1234", "--body", "## 🎯 Goal\nShip it"])

    expect(sentDescription()[0]).toEqual({
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "🎯 Goal" }],
    })
  })

  it("--prepend-description merges converted nodes ahead of the existing ADF", async () => {
    const existing = {
      type: "table",
      content: [{ type: "tableRow", content: [] }],
    }
    client.getIssue?.mockResolvedValue({
      fields: { description: { type: "doc", version: 1, content: [existing] } },
    })

    await parse([
      "edit",
      "SHOP-1234",
      "--prepend-description",
      "### Goal\nSome text.\n",
    ])

    expect(client.updateIssue).toHaveBeenCalledWith("SHOP-1234", {
      description: { type: "doc", version: 1, content: [...GOAL, existing] },
    })
  })

  it("--append-description - reads stdin and lands after the existing ADF", async () => {
    const existing = { type: "rule" }
    client.getIssue?.mockResolvedValue({
      fields: { description: { type: "doc", version: 1, content: [existing] } },
    })
    stdin = "### Goal\nSome text.\n"

    await parse(["edit", "SHOP-1234", "--append-description", "-"])

    expect(sentDescription()).toEqual([existing, ...GOAL])
  })

  it("issue create converts the description the same way", async () => {
    await parse([
      "create",
      "--project",
      "SHOP",
      "--type",
      "Task",
      "--summary",
      "Tidy",
      "--body",
      "### Goal\nSome text.\n",
    ])

    const fields = client.createIssue?.mock.calls[0]?.[0] as {
      description: { content: Node[] }
    }
    expect(fields.description.content).toEqual(GOAL)
  })
})
