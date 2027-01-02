<div align="center">

🎫

# Jira CLI

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=node.js&logoColor=white)
![npm](https://img.shields.io/npm/v/@kud/jira-cli?style=flat-square&color=CB3837)
![MIT](https://img.shields.io/badge/licence-MIT-22C55E?style=flat-square)

**Jira on the command line — read issues, comments and attachments as plain text**

<a href="https://kud.io/projects/jira-cli">Website</a> · <a href="https://kud.io/projects/jira-cli/docs">Documentation</a>

</div>

## Features

- **Attachments as text** — list what is attached, with the comment it came from, and print text files straight to stdout or download the rest
- **Plain and pipeable** — black and white output, `--json` on most reads, stable exit codes
- **Full issue workflow** — create, edit, transition (with a resolution), comment, link, watch, rank and log work
- **Projects, boards and sprints** — browse projects, boards, sprints, epics and the backlog, read a board's settings, and list a board's issues through one of its quick filters
- **Saved filters** — view, create, edit, share and delete filters, with the owner named when a change is refused
- **Automation rules** — list, export, import and switch Jira Automation rules, with secrets redacted on request
- **Workflows** — read statuses, transitions and conditions, and find the workflow an issue type uses; `whoami --permissions` says what the account may administer
- **Interactive board** — bare `jira` opens your issues as tabs, with search and in-place writes; Ink loads only for this view

## Install

```sh
npm install -g @kud/jira-cli
```

## Usage

Only the API token is a secret, so only the token comes from the environment:

```sh
export ATLASSIAN_API_TOKEN=...
jira init --base-url jira.example.com --email you@example.com
```

```console
$ jira attachment list ACME-1234
ID      FILENAME     SIZE   TYPE        FROM
292542  error.log    22.0KB text/plain  comment by Ada Lovelace
292731  screen.png   118KB  image/png   description

$ jira attachment read ACME-1234 error.log | grep -i timeout
```

Run `jira` with no arguments in a terminal for the interactive board.

![The jira interactive board in a terminal: tabs for To do, In progress and Done, and under In progress the invented SHOP issues grouped by epic, each with a priority mark, type label, summary and age, above the key hints](assets/interactive/issues.png)

## Development

```sh
git clone https://github.com/kud/jira-cli.git
cd jira-cli
npm install
npm run dev
```

📚 **Full documentation → [jira-cli/docs](https://kud.io/projects/jira-cli/docs)**
