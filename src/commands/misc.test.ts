import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Command } from "commander"
import type { JiraClient } from "@kud/jira"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { palette } from "../output/format.js"
import { registerApiCommand } from "./misc.js"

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
        baseUrl: "https://example.atlassian.net",
        email: "user@example.com",
        token: "unused",
        customFields: [],
      },
      out: palette(false),
    }),
  }
})

let client: { request: ReturnType<typeof vi.fn> }

const stdoutWrite = vi.spyOn(process.stdout, "write")
const stderrWrite = vi.spyOn(process.stderr, "write")

beforeEach(() => {
  client = { request: vi.fn() }
  stdoutWrite.mockClear().mockReturnValue(true)
  stderrWrite.mockClear().mockReturnValue(true)
})

const parse = (args: string[]): Promise<unknown> => {
  const program = new Command()
  registerApiCommand(program)
  return program.parseAsync(["node", "jira", ...args])
}

describe("jira api", () => {
  it("prints nothing on an empty 2xx body — 'null' would claim data that is not there", async () => {
    // request() resolves to undefined on an empty 2xx body, as link and
    // watcher POSTs return; earlier versions threw "Unexpected end of JSON
    // input".
    client.request.mockResolvedValue(undefined)

    await expect(
      parse(["api", "/rest/api/3/issue/ABC-1/watchers", "-X", "POST"]),
    ).resolves.not.toThrow()

    expect(client.request).toHaveBeenCalledWith(
      "/rest/api/3/issue/ABC-1/watchers",
      { method: "POST" },
    )
    expect(stdoutWrite).not.toHaveBeenCalled()
    expect(stderrWrite).not.toHaveBeenCalled()
  })
})

describe("jira api --input", () => {
  const body = JSON.stringify({ fields: { summary: "Tidy 🎯" } })

  it("sends a file's contents as the request body", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "jira-api-")), "body.json")
    writeFileSync(file, body)
    client.request.mockResolvedValue(undefined)

    await parse([
      "api",
      "/rest/api/3/issue/SHOP-1234",
      "-X",
      "PUT",
      "--input",
      file,
    ])

    expect(client.request).toHaveBeenCalledWith("/rest/api/3/issue/SHOP-1234", {
      method: "PUT",
      body,
    })
  })

  it("reads stdin with --input -", async () => {
    stdin = body
    client.request.mockResolvedValue(undefined)

    await parse([
      "api",
      "/rest/api/3/issue/SHOP-1234",
      "-X",
      "PUT",
      "--input",
      "-",
    ])

    expect(client.request).toHaveBeenCalledWith("/rest/api/3/issue/SHOP-1234", {
      method: "PUT",
      body,
    })
  })

  it("exits 2 on invalid JSON without calling Jira", async () => {
    stdin = "{ not json"

    await expect(
      parse([
        "api",
        "/rest/api/3/issue/SHOP-1234",
        "-X",
        "PUT",
        "--input",
        "-",
      ]),
    ).rejects.toMatchObject({ name: "ExitError", code: 2 })
    expect(client.request).not.toHaveBeenCalled()
  })

  it("exits 2 on a missing file", async () => {
    await expect(
      parse(["api", "/x", "--input", join(tmpdir(), "jira-api-missing.json")]),
    ).rejects.toMatchObject({ name: "ExitError", code: 2 })
    expect(client.request).not.toHaveBeenCalled()
  })

  it("refuses --data and --input together", async () => {
    await expect(
      parse(["api", "/x", "-X", "POST", "-d", "{}", "--input", "-"]),
    ).rejects.toMatchObject({
      name: "ExitError",
      code: 2,
      message: expect.stringMatching(/mutually exclusive/),
    })
    expect(client.request).not.toHaveBeenCalled()
  })
})
