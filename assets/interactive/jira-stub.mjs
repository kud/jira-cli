// A stand-in for the Jira REST API, preloaded with `node --import` so the real
// interactive view runs its live code path on invented data. Every request is
// answered here: nothing reaches the network.

const SITE = "https://jira.example.com"
const HOUR = 60 * 60 * 1000

const STATUSES = {
  todo: { id: "10000", name: "To Do", statusCategory: { key: "new" } },
  doing: {
    id: "10001",
    name: "In Progress",
    statusCategory: { key: "indeterminate" },
  },
  review: {
    id: "10002",
    name: "In Review",
    statusCategory: { key: "indeterminate" },
  },
  done: { id: "10003", name: "Done", statusCategory: { key: "done" } },
}

const ME = { accountId: "ada", displayName: "Ada Okafor" }
const LEAD = { accountId: "bram", displayName: "Bram Nilsen" }

const CHECKOUT = { key: "SHOP-1200", summary: "Checkout and basket fixes" }
const STOREFRONT = { key: "SHOP-1180", summary: "Storefront refresh" }

const issue = (
  key,
  summary,
  { type, status, priority = "Medium", parent, assignee = ME, age },
) => ({
  key,
  fields: {
    summary,
    status: STATUSES[status],
    issuetype: { name: type, hierarchyLevel: type === "Epic" ? 1 : 0 },
    priority: { name: priority },
    assignee,
    updated: new Date(Date.now() - age * HOUR).toISOString(),
    ...(parent
      ? { parent: { key: parent.key, fields: { summary: parent.summary } } }
      : {}),
  },
})

const ISSUES = [
  issue(CHECKOUT.key, CHECKOUT.summary, {
    type: "Epic",
    status: "doing",
    age: 3,
  }),
  issue(STOREFRONT.key, STOREFRONT.summary, {
    type: "Epic",
    status: "doing",
    assignee: LEAD,
    age: 30,
  }),
  issue("SHOP-1234", "Checkout total ignores the discount on the last item", {
    type: "Bug",
    status: "doing",
    priority: "High",
    parent: CHECKOUT,
    age: 2,
  }),
  issue("SHOP-1241", "Show delivery estimates before payment", {
    type: "Story",
    status: "review",
    parent: CHECKOUT,
    age: 5,
  }),
  issue("SHOP-1252", "Rotate the staging database credentials", {
    type: "Task",
    status: "doing",
    priority: "Highest",
    age: 7,
  }),
  issue("SHOP-1219", "Coupon field accepts whitespace-only codes", {
    type: "Bug",
    status: "doing",
    priority: "Low",
    parent: CHECKOUT,
    age: 26,
  }),
  issue("SHOP-1228", "Add a dark theme to the storefront", {
    type: "Story",
    status: "review",
    parent: STOREFRONT,
    age: 28,
  }),
  issue("SHOP-1237", "Serve product images at responsive sizes", {
    type: "Task",
    status: "doing",
    parent: STOREFRONT,
    age: 75,
  }),
  issue("SHOP-1247", "Search returns stale results after a filter change", {
    type: "Bug",
    status: "todo",
    parent: CHECKOUT,
    age: 50,
  }),
  issue("SHOP-1249", "Let shoppers save a basket for later", {
    type: "Story",
    status: "todo",
    parent: CHECKOUT,
    age: 98,
  }),
  issue("SHOP-1251", "Document the returns webhook", {
    type: "Task",
    status: "todo",
    priority: "Low",
    age: 120,
  }),
  issue("SHOP-1208", "Show the VAT breakdown on the order summary", {
    type: "Story",
    status: "done",
    parent: CHECKOUT,
    age: 52,
  }),
  issue("SHOP-1213", "Keep the basket after signing in", {
    type: "Bug",
    status: "done",
    parent: STOREFRONT,
    age: 100,
  }),
]

const search = (jql) => {
  const keys = /^key in \((.*)\)/.exec(jql)?.[1]
  const found = keys
    ? ISSUES.filter((i) => keys.includes(i.key))
    : ISSUES.filter((i) => i.fields.assignee === ME)
  return {
    issues: found.toSorted((a, b) =>
      b.fields.updated.localeCompare(a.fields.updated),
    ),
    isLast: true,
  }
}

const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input)
  if (url.origin === SITE && url.pathname === "/rest/api/3/myself")
    return reply(ME)
  if (url.origin === SITE && url.pathname === "/rest/api/3/search/jql")
    return reply(search(JSON.parse(init.body).jql))
  return reply({ errorMessages: [`Not stubbed: ${url.pathname}`] }, 404)
}
