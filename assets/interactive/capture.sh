#!/bin/sh
# Re-makes issues.png from the real interactive view on the invented data in
# jira-stub.mjs. Needs `freeze` (https://github.com/charmbracelet/freeze) on
# PATH and JetBrainsMono Nerd Font installed, which draws the rounded type pills.
set -eu
cd "$(dirname "$0")/../.."

npm run build

export ATLASSIAN_BASE_URL=jira.example.com
export ATLASSIAN_USER_EMAIL=ada@example.com
export ATLASSIAN_API_TOKEN=unused-by-the-stub
export JIRA_CONFIG_FILE="$PWD/assets/interactive/no-config.json"
export FORCE_COLOR=3

# bin/freeze corrects one escape sequence on the way to the real freeze.
FREEZE=$(command -v freeze)
export FREEZE PATH="$PWD/assets/interactive/bin:$PATH"

npx --yes @kud/cli-shot@0.3.2 --out assets/interactive --only issues --no-mock \
  --cols 100 --rows 22 --settle 1000 \
  -- node --import ./assets/interactive/jira-stub.mjs dist/index.js
