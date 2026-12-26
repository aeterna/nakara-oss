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
#   bash tools/release-all.sh --only devkit [--dry-run]   # one release: a package folder name, tickets or starter-kit
# Resumable: a release whose tag already exists on this commit is skipped. A tag on another commit stops the script,
# except for fivem-devkit and nakara-tickets (not in the kit zip): those are skipped, with a warning if their files changed.
# Ends by starting the site build (pages.yml). RELEASE_SLEEP overrides the seconds between polls and retries (tests).
# Every wait has a deadline; the summary at the end says how many of the planned releases exist.
# Written by Claude Code - Claude Opus 5.5 (from the pilot.1 script of 2026-12-06).
set -euo pipefail
R=aeterna/nakara-oss
DRY=0; ONLY=""
usage() { echo "usage: bash tools/release-all.sh [--dry-run] [--only <package>]" >&2; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --only) case "${2:-}" in ""|-*) usage ;; esac; ONLY=$2; shift ;;
    *) usage ;;
  esac
  shift
done

stop() { echo "✗ $1: run the same command again to continue" >&2; exit 1; }
nap() { sleep "${RELEASE_SLEEP:-$1}"; }
retry() { # $1 step name, then a read-only command; prints its output, 3 tries
  local step=$1 n out; shift
  for n in 1 2 3; do
    if out=$("$@"); then printf '%s' "$out"; return 0; fi
    [ "$n" = 3 ] || nap 5
  done
  stop "$step failed 3 times"
}

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
command -v gh >/dev/null || { echo "✗ gh is not installed" >&2; exit 2; }
timeout 30 gh auth status >/dev/null 2>&1 || { echo "✗ gh is not logged in (gh auth login)" >&2; exit 2; }

retry "fetching main" timeout 60 git fetch -q origin main
HEAD=$(git rev-parse HEAD)
REMOTE=$(retry "reading main from GitHub" timeout 30 gh api "repos/$R/commits/main" --jq .sha)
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
if [ -n "$ONLY" ]; then
  # tickets has "-" as its package input, so it is named after its workflow.
  names=$(printf '%s\n' "$PLAN" | awk '{ print ($2 == "-" ? "tickets" : $2) }' | tr '\n' ' ')
  PLAN=$(printf '%s\n' "$PLAN" | awk -v want="$ONLY" '($2 == "-" ? "tickets" : $2) == want')
  [ -n "$PLAN" ] || { echo "✗ unknown package '$ONLY', valid: $names" >&2; exit 2; }
  case "$ONLY" in devkit|tickets|starter-kit) ;; *) echo "⚠ --only $ONLY: the kit zip still holds the older $ONLY until starter-kit is released again" ;; esac
fi
TOTAL=$(printf '%s\n' "$PLAN" | wc -l | tr -d ' ')
echo "main = $HEAD"
echo "plan ($TOTAL releases, in order):"
printf '%s\n' "$PLAN" | awk '{ printf "  %2d. %-22s %s\n", NR, $1, $3 }'
enc() { printf %s "$1" | sed 's/@/%40/'; }

release_exists() { # $1 tag → 0 exists, 1 GitHub says "release not found"; any other answer is retried, then stops
  local n err
  for n in 1 2 3; do
    if err=$(timeout 30 gh release view "$1" --repo "$R" 2>&1 >/dev/null); then return 0; fi
    case "$err" in *"release not found"*) return 1 ;; esac
    [ "$n" = 3 ] || nap 5
  done
  stop "cannot tell whether release $1 exists (${err:-timed out})"
}

UNRELEASED="" # the warnings again, for the final lines
warn_unreleased() { # $1 tag, $2 its commit, then the paths that release ships
  local tag=$1 c=$2 rc=0 line=""; shift 2
  git cat-file -e "$c^{commit}" 2>/dev/null || timeout 60 git fetch -q origin "refs/tags/$tag" || true
  git diff --quiet "$c" HEAD -- "$@" || rc=$?
  case "$rc" in
    0) ;;
    1) line="  ⚠ $tag: $* changed since that release. The change is NOT released and needs a version bump." ;;
    *) line="  ⚠ $tag: cannot compare $* with ${c:0:12}, so unreleased changes are not ruled out." ;;
  esac
  [ -n "$line" ] || return 0
  echo "$line"
  case "$UNRELEASED" in *"$line"*) ;; *) UNRELEASED+="$line"$'\n' ;; esac
}

done_already() { # $1 tag, $2 workflow, $3 package → 0 when there is nothing to release, 1 when it does not exist
  local c
  release_exists "$1" || return 1
  c=$(retry "reading the commit of $1" timeout 30 gh api "repos/$R/commits/$(enc "$1")" --jq .sha) || exit 1
  [ "$c" != "$HEAD" ] || return 0
  case "$2 $3" in
    "release.yml devkit") echo "  $1 is already released from ${c:0:12}: skip"; warn_unreleased "$1" "$c" packages/devkit ;;
    "tickets-release.yml -") echo "  $1 is already released from ${c:0:12}: skip"; warn_unreleased "$1" "$c" packages/tickets tickets ;;
    *) echo "✗ $1 exists on ${c:0:12}, not on ${HEAD:0:12}"; exit 1 ;;
  esac
}

# The two packages outside the kit zip are checked now, so their warnings come before the question.
while read -r wf pkg tag; do
  case "$wf $pkg" in "release.yml devkit"|"tickets-release.yml -") done_already "$tag" "$wf" "$pkg" || true ;; esac
done <<< "$PLAN"
[ "$DRY" = 1 ] && { echo "dry run: nothing released"; exit 0; }
read -r -p "Release these $TOTAL from ${HEAD:0:12}? [y/N] " ok || ok=""
case "$ok" in y|Y) ;; *) echo "nothing released"; exit 1 ;; esac

released=0; skipped=0
summary() { echo "== summary: $released released · $skipped already there · $((TOTAL - released - skipped)) not done (of $TOTAL)"; }
trap 'rc=$?; summary; [ "$rc" = 0 ] || echo "stopped with exit $rc"' EXIT

run_one() { # $1 workflow, $2 package input or "-"
  local wf=$1 pkg=$2 before id="" st env deadline now n left open sha
  # A run left over from an earlier attempt could still publish: a second one must not be started beside it.
  open=$(retry "listing unfinished runs of $wf" timeout 30 gh run list --repo "$R" --workflow "$wf" --branch main --limit 100 \
    --json databaseId,status,url --jq '[.[] | select(.status != "completed")][0] | select(. != null) | "\(.databaseId) \(.url)"') || exit 1
  [ -z "$open" ] || stop "run ${open%% *} of $wf is unfinished (${open#* }). Wait for it to end or cancel it first"
  before=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  # Not retried: a dispatch that looked failed may still have started a run.
  local args=(--repo "$R" --ref main)
  [ "$pkg" = "-" ] || args+=(-f "package=$pkg")
  timeout 60 gh workflow run "$wf" "${args[@]}" \
    || stop "starting $wf $pkg failed or timed out (check gh run list first: the run may have started)"
  for _ in $(seq 1 30); do
    id=$(timeout 30 gh run list --repo "$R" --workflow "$wf" --branch main --event workflow_dispatch \
      --created ">=$before" --limit 1 --json databaseId --jq '.[0].databaseId // ""' || true)
    [ -n "$id" ] && break; nap 4
  done
  [ -n "$id" ] || stop "$wf $pkg: the run did not appear within 120 s (check gh run list first)"
  echo "  run $id"
  deadline=$(( $(date +%s) + 1800 ))
  while :; do
    [ "$(date +%s)" -lt "$deadline" ] || stop "run $id: no approval gate within 30 min"
    st=$(timeout 30 gh run view "$id" --repo "$R" --json status,conclusion --jq '.status+" "+.conclusion' || true)
    case "$st" in completed\ *) echo "✗ run $id ended before the gate: $st (gh run view $id --repo $R --log-failed)"; exit 1 ;; esac
    env=$(release_gate "$id" || true)
    [ -n "$env" ] && break; nap 10
  done
  # The dispatch takes whatever main is at that moment, so check the run's own commit before approving it.
  sha=$(retry "reading the commit of run $id" timeout 30 gh run view "$id" --repo "$R" --json headSha --jq .headSha) || exit 1
  [ "$sha" = "$HEAD" ] || { echo "✗ run $id is on '${sha:0:12}', not ${HEAD:0:12}: not approved. If main moved, cancel it: gh run cancel $id --repo $R"; exit 1; }
  for n in 1 2 3; do
    timeout 30 gh api -X POST "repos/$R/actions/runs/$id/pending_deployments" -F "environment_ids[]=$env" \
      -f state=approved -f comment="release-all.sh from ${HEAD:0:12}" >/dev/null && break
    nap 5
    # The POST may have arrived although the reply was lost: only send it again while the gate is still there.
    env=$(retry "re-reading the approval gate of run $id" release_gate "$id") || exit 1
    [ -n "$env" ] || break
    [ "$n" != 3 ] || stop "approving run $id failed 3 times"
  done
  deadline=$(( $(date +%s) + 1800 )); n=1
  until left=$(( deadline - $(date +%s) )); [ "$left" -gt 0 ] && timeout "$left" gh run watch "$id" --repo "$R" --exit-status >/dev/null; do
    st=$(timeout 30 gh run view "$id" --repo "$R" --json status,conclusion --jq '.status+" "+.conclusion' || true)
    case "$st" in
      "completed success") break ;;
      completed\ *) echo "✗ run $id failed: gh run view $id --repo $R --log-failed"; exit 1 ;;
    esac
    [ "$n" -lt 3 ] && [ "$(date +%s)" -lt "$deadline" ] \
      || stop "watching run $id failed or timed out (wait until it has finished: gh run view $id --repo $R)"
    n=$((n + 1)); nap 60 # long enough for a short network drop to pass
  done
  now=$(retry "checking that main has not moved" timeout 30 gh api "repos/$R/commits/main" --jq .sha) || exit 1
  [ "$now" = "$HEAD" ] || { echo "✗ main moved to ${now:0:12} during the releases: stop, the kit zip needs one commit"; exit 1; }
}

release_gate() { # $1 run id → id of the waiting `release` environment, empty when none
  timeout 30 gh api "repos/$R/actions/runs/$1/pending_deployments" \
    --jq '[.[] | select(.environment.name=="release") | .environment.id][0] // ""'
}

while read -r -u 3 wf pkg tag; do
  echo "== $tag"
  if done_already "$tag" "$wf" "$pkg"; then echo "  already there: skip"; skipped=$((skipped + 1)); continue; fi
  run_one "$wf" "$pkg"
  done_already "$tag" "$wf" "$pkg" || stop "run finished but $tag has no release"
  released=$((released + 1))
done 3<<< "$PLAN"

echo "== checks"
fail=0
for u in $(cat recipes/qbox/recipe.yaml recipes/esx/recipe.yaml \
  | grep -o 'https://github.com/aeterna/nakara-oss/releases/download/[^"'"'"' ]*' | sort -u); do
  timeout 60 curl -sfIL -o /dev/null "$u" && echo "  ok ${u##*/}" || { echo "  ✗ recipe URL $u"; fail=1; }
done
echo "  npm dist-tags: $(timeout 30 npm view @aeterna_game/fivem-devkit dist-tags --json 2>/dev/null | tr -d '\n ')"
echo "  GitHub latest: $(timeout 30 gh api "repos/$R/releases/latest" --jq .tag_name 2>/dev/null || echo none)"
# Releases made with GITHUB_TOKEN start no workflow, so the site would wait for the daily run.
timeout 60 gh workflow run pages.yml --repo "$R" --ref main \
  || echo "  ⚠ could not start the site build (pages.yml): the daily run will pick the releases up"
printf '%s' "$UNRELEASED"
[ "$fail" = 0 ] || { echo "✗ see the lines above"; exit 1; }
if [ -n "$UNRELEASED" ]; then
  echo "⚠ the $TOTAL planned tags exist, but NOT everything at ${HEAD:0:12} is released (see the warnings above)"
else
  echo "✅ all $TOTAL releases exist, the kit packages on ${HEAD:0:12}"
fi
