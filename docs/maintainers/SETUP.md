# Creating the GitHub repo — one-time setup (owner)

Do these **before** the first public push. A repo that is public before its gates exist has a
window with no gates.

1. Create `aeterna/nakara-oss` as **private** first, push `main`.
2. Settings → General
   - Merge button: allow **squash** only · "Automatically delete head branches" on
   - Releases: **Enable release immutability** on
3. Settings → Actions → General
   - Actions permissions: allow only actions pinned to a full SHA and created by GitHub or
     verified creators, plus `leafo/*`, `rhysd/actionlint`, `zizmorcore/*`
   - **Fork pull request workflows from outside collaborators: "Require approval for all external contributors"**
   - Workflow permissions: **Read repository contents** (default token read-only) ·
     "Allow GitHub Actions to create and approve pull requests" **off**
4. Settings → Environments → new `release`
   - Required reviewers: owner · "Prevent self-review" **off** (single maintainer) ·
     Deployment branches: `main` only
5. Rulesets (from this folder):
   ```bash
   for f in .github/rulesets/*.json; do gh api repos/aeterna/nakara-oss/rulesets --method POST --input "$f"; done
   ```
   `release-tags` blocks moving or deleting any tag (GitHub refuses the Actions app as a ruleset
   bypass actor, so tag *creation* cannot be limited to the workflow; only people with write access —
   the owner — can create tags, and immutable releases lock a released tag). `dev-gates` and `main-gates` have no bypass (CI must pass for everyone, owner included); `dev` takes
   squash merges with linear history, `main` takes only merge-commit promotions from `dev`. `owner-review` (on both) lets the
   owner merge their own PRs without a second reviewer (there is no second maintainer yet) —
   every outside PR still needs owner approval of the latest push.
6. Settings → Code security: **Secret scanning + push protection** on · **Private vulnerability reporting** on ·
   Dependabot alerts + security updates on
7. npm (org `aeterna_game` exists since 2026-10-11). npm cannot attach a trusted publisher to a package
   that has never been published, so the first version is a hand-published stub:
   1. `npm login --auth-type=web` (browser login — not a token; a 2FA-bypassing token makes `npm trust`
      fail with E401)
   2. publish the empty `0.0.0` stub under the `bootstrap` dist-tag (`--provenance=false`; `latest` stays
      unset until CI publishes the real release)
   3. package settings → **Trusted publisher**: GitHub Actions · `aeterna/nakara-oss` · workflow
      `release.yml` · environment `release`; then **Require two-factor authentication and disallow tokens**
   4. run the `release` workflow for `devkit` within the same day — an unused trusted-publisher config
      expires (npm, Oct 2026)
   5. revoke any npm token created while setting this up. No npm token is ever stored in GitHub.
8. Push once more, open a test PR from a fork account, confirm: CI waits for approval · DCO job
   fails on an unsigned commit · merge is blocked until approval.
9. Flip visibility to **public**, then **immediately** set what GitHub only allows on public repos
   (checked 2026-10-10 on the Team plan — the API refuses these while private):
   ```bash
   R=aeterna/nakara-oss
   gh api -X PUT repos/$R/actions/permissions/fork-pr-contributor-approval -f approval_policy=all_external_contributors
   gh api -X PUT repos/$R/private-vulnerability-reporting
   gh api -X PUT repos/$R/environments/release --input - <<JSON
   {"reviewers":[{"type":"User","id":$(gh api users/tanakon8529 -q .id)}],"prevent_self_review":false,
    "deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
   JSON
   ```
   Until then the `release` environment has **no approval step** — only the branch policy (`main`).
   That is acceptable while private because only the owner can dispatch a workflow.

## Releasing

Actions → release → Run workflow → `package` = `cargen-fix` (or `devkit`). The build job tests and
bundles; the publish job waits for your approval in the `release` environment, then attests,
tags `<resource>@<version>`, and creates the GitHub release (and npm publish for devkit).
Version + notes come from the package's `fxmanifest.lua`/`package.json` and its CHANGELOG — bump
those in a normal PR first.

### Pre-release (pilot)

A version with a pre-release part (`0.3.0-pilot.1`, ADR 0006 decision 11) is released the same way. `release.yml`
and `tickets-release.yml` then mark the GitHub release as a pre-release (never "latest"), the devkit goes to npm
under the dist-tag named by the pre-release id (`pilot`, so `npm install` without a tag keeps the last stable
version), and the release notes open with a Pilot banner (`pilotNotice` in `.github/scripts/oss-manifest.mjs`).
The Pages site lists stable releases only.

Starter Kit order when every package gets a new version, all from one `main` commit (nothing may merge into `main` until
the kit zip is out):

1. `release` for each package in `kits/starter/resources.cfg` (15), plus `gate`, `pulse` and `devkit`.
2. `tickets-release` (tag `nakara-tickets@<version>`).
3. `release` with `package` = `starter-kit` last.
4. Check that each recipe URL under `recipes/` now downloads (`curl -sfI -L <url>`).

`bash tools/release-all.sh` does steps 1–4 in this order from a clean checkout of `main` (it approves each `release`
gate with your `gh` login, so running it is pressing Approve). `--dry-run` prints the plan only. It reads every tag from
the files at that commit, skips a release that already exists on it, stops if a kit package exists on another commit
or `main` moves, has a deadline on every wait, and ends with a summary of how many of the planned releases exist.
`devkit` and `nakara-tickets` (not in the kit zip) are skipped when released from another commit, with a warning if
their files changed since (bump the version to release them). It then starts the `pages` workflow.
`--only <package>` (e.g. `devkit`, `tickets`, `starter-kit`) releases just that one line of the plan.

When only some packages changed: release those with `--only <package>`, then `--only starter-kit` with a new version in
`kits/starter/CHANGELOG.md`. The kit zip takes the other packages from their older releases, and `build-kit-zip.mjs` stops
if the code of any of them differs from the commit being built (ADR 0005, amendment 2026-12-26).

It never starts a run while an earlier run of the same workflow is unfinished (wait for it or cancel it first), and it
approves only a run whose commit is the one checked out.
