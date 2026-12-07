#!/usr/bin/env bash
# Release every Starter Kit package, Nakara Tickets and the kit zip from one `main` commit, in the order of
# docs/maintainers/SETUP.md ("Starter Kit order"). For the owner only: running this script approves each `release`
# environment gate with YOUR gh login, so running it is the same as pressing Approve on every run.
#
# Versions and tags come from the files at that commit (fxmanifest.lua, package.json, kits/starter/CHANGELOG.md),
# the same way release.yml / tickets-release.yml / build-kit-zip.mjs read them. Works for pilots and stable versions.
#
# Usage (from a clean checkout of main, after the promotion PR dev → main has merged):
#   bash tools/release-all.sh --dry-run    # print the plan, release nothing
#   bash tools/release-all.sh              # asks once, then releases
# Resumable: a release whose tag already exists on this commit is skipped; a tag on another commit stops the script.
# Every wait has a deadline; the summary at the end says how many of the planned releases exist.
# Written by Claude Code - Claude Opus 5.5 (from the pilot.1 script of 2026-12-06).
set -euo pipefail
R=aeterna/nakara-oss
DRY=0
case "${1:-}" in --dry-run) DRY=1 ;; "") ;; *) echo "usage: bash tools/release-all.sh [--dry-run]" >&2; exit 2 ;; esac

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
command -v gh >/dev/null || { echo "✗ gh is not installed" >&2; exit 2; }
timeout 30 gh auth status >/dev/null 2>&1 || { echo "✗ gh is not logged in (gh auth login)" >&2; exit 2; }

timeout 60 git fetch -q origin main
HEAD=$(git rev-parse HEAD)
REMOTE=$(timeout 30 gh api "repos/$R/commits/main" --jq .sha)
[ "$HEAD" = "$REMOTE" ] || { echo "✗ this checkout is at ${HEAD:0:12}, main is at ${REMOTE:0:12}: check out main and pull" >&2; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "✗ the checkout has local changes" >&2; exit 1; }

# Plan: "<workflow> <package-input> <tag>" per line, in release order.
PLAN=$(node --input-type=module -e '
import { readFileSync } from "node:fs";
import path from "node:path";
import { resourcePackages, fxVersion } from "./.github/scripts/oss-manifest.mjs";
const byRes = new Map(resourcePackages().map((p) => [JSON.parse(readFileSync(p.ossPath, "utf8")).resource, p]));
const cfg = readFileSync("kits/starter/resources.cfg", "utf8");
const kitRes = [...cfg.matchAll(/^\s*ensure\s+(aeterna_[a-z0-9_]+)/gm)].map((m) => m[1]);
const lines = [];
for (const res of [...new Set([...kitRes, "aeterna_gate", "aeterna_pulse"])]) {
  const p = byRes.get(res);
  if (!p) { console.error(`no package folder for ${res}`); process.exit(1); }
  const v = fxVersion(p.dir).version;
  if (!v) { console.error(`${p.pkg}: fxmanifest.lua has no version`); process.exit(1); }
  lines.push(`release.yml ${p.pkg} ${res}@${v}`);
}
const dev = JSON.parse(readFileSync("packages/devkit/package.json", "utf8")).version;
lines.push(`release.yml devkit fivem-devkit@${dev}`);
const fx = fxVersion("packages/tickets").version;
const app = JSON.parse(readFileSync("tickets/apps/server/package.json", "utf8")).version;
if (fx !== app) { console.error(`tickets version mismatch: fxmanifest ${fx} vs server app ${app}`); process.exit(1); }
lines.push(`tickets-release.yml - nakara-tickets@${fx}`);
const kit = readFileSync("kits/starter/CHANGELOG.md", "utf8").match(/^##\s*\[?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\]?/m)?.[1];
if (!kit) { console.error("kits/starter/CHANGELOG.md has no version heading"); process.exit(1); }
lines.push(`release.yml starter-kit aeterna-starter-kit@${kit}`);
console.log(lines.join("\n"));
')
TOTAL=$(printf '%s\n' "$PLAN" | wc -l | tr -d ' ')
echo "main = $HEAD"
echo "plan ($TOTAL releases, in order):"
printf '%s\n' "$PLAN" | awk '{ printf "  %2d. %-22s %s\n", NR, $1, $3 }'
[ "$DRY" = 1 ] && { echo "dry run: nothing released"; exit 0; }
read -r -p "Release these $TOTAL from ${HEAD:0:12}? [y/N] " ok; [ "$ok" = y ] || exit 1

released=0; skipped=0
summary() { echo "== summary: $released released · $skipped already there · $((TOTAL - released - skipped)) not done (of $TOTAL)"; }
trap 'summary' EXIT

enc() { printf %s "$1" | sed 's/@/%40/'; }

done_already() { # $1 tag → 0 when it exists on HEAD, 1 when it does not exist; exits when it is on another commit
  timeout 30 gh release view "$1" --repo "$R" >/dev/null 2>&1 || return 1
  local c; c=$(timeout 30 gh api "repos/$R/commits/$(enc "$1")" --jq .sha)
  [ "$c" = "$HEAD" ] || { echo "✗ $1 exists on ${c:0:12}, not on ${HEAD:0:12}"; exit 1; }
}

run_one() { # $1 workflow, $2 package input or "-"
  local wf=$1 pkg=$2 before id="" st env deadline now
  before=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  if [ "$pkg" = "-" ]; then timeout 60 gh workflow run "$wf" --repo "$R" --ref main
  else timeout 60 gh workflow run "$wf" --repo "$R" --ref main -f package="$pkg"; fi
  for _ in $(seq 1 30); do
    id=$(timeout 30 gh run list --repo "$R" --workflow "$wf" --branch main --event workflow_dispatch \
      --created ">=$before" --limit 1 --json databaseId --jq '.[0].databaseId // ""' || true)
    [ -n "$id" ] && break; sleep 4
  done
  [ -n "$id" ] || { echo "✗ $wf $pkg: the run did not appear within 120 s"; exit 1; }
  echo "  run $id"
  deadline=$(( $(date +%s) + 1800 ))
  while :; do
    [ "$(date +%s)" -lt "$deadline" ] || { echo "✗ run $id: no approval gate within 30 min"; exit 1; }
    st=$(timeout 30 gh run view "$id" --repo "$R" --json status,conclusion --jq '.status+" "+.conclusion' || true)
    case "$st" in completed\ *) echo "✗ run $id ended before the gate: $st (gh run view $id --repo $R --log-failed)"; exit 1 ;; esac
    env=$(timeout 30 gh api "repos/$R/actions/runs/$id/pending_deployments" \
      --jq '[.[] | select(.environment.name=="release") | .environment.id][0] // ""' || true)
    [ -n "$env" ] && break; sleep 10
  done
  timeout 30 gh api -X POST "repos/$R/actions/runs/$id/pending_deployments" -F "environment_ids[]=$env" \
    -f state=approved -f comment="release-all.sh from ${HEAD:0:12}" >/dev/null
  timeout 1800 gh run watch "$id" --repo "$R" --exit-status >/dev/null \
    || { echo "✗ run $id failed or timed out: gh run view $id --repo $R --log-failed"; exit 1; }
  now=$(timeout 30 gh api "repos/$R/commits/main" --jq .sha)
  [ "$now" = "$HEAD" ] || { echo "✗ main moved to ${now:0:12} during the releases: stop, the kit zip needs one commit"; exit 1; }
}

while read -r wf pkg tag; do
  echo "== $tag"
  if done_already "$tag"; then echo "  already released on this commit: skip"; skipped=$((skipped + 1)); continue; fi
  run_one "$wf" "$pkg"
  done_already "$tag" || { echo "✗ run finished but $tag has no release"; exit 1; }
  released=$((released + 1))
done <<< "$PLAN"

echo "== checks"
fail=0
for u in $(cat recipes/qbox/recipe.yaml recipes/esx/recipe.yaml \
  | grep -o 'https://github.com/aeterna/nakara-oss/releases/download/[^"'"'"' ]*' | sort -u); do
  timeout 60 curl -sfIL -o /dev/null "$u" && echo "  ok ${u##*/}" || { echo "  ✗ recipe URL $u"; fail=1; }
done
echo "  npm dist-tags: $(timeout 30 npm view @aeterna_game/fivem-devkit dist-tags --json 2>/dev/null | tr -d '\n ')"
echo "  GitHub latest: $(timeout 30 gh api "repos/$R/releases/latest" --jq .tag_name 2>/dev/null || echo none)"
[ "$fail" = 0 ] && echo "✅ all $TOTAL releases are on ${HEAD:0:12}" || { echo "✗ see the lines above"; exit 1; }
