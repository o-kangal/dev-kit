# dev-kit

[![CI](https://github.com/o-kangal/dev-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/o-kangal/dev-kit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22+](https://img.shields.io/badge/node-22%2B-339933?logo=node.js&logoColor=white)
![No dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)

**A development system for building software with [Claude Code](https://claude.com/claude-code), packaged so every new project starts with it on day one.**

One command sets up a project the way I want every project to work: a plan an agent can follow one task at a time, tight permissions for what the agent may touch, CI that scans for secrets and vulnerable code, pinned and automatically updated dependencies, protected branches and documented release steps. Optional modules add the same depth for TypeScript, Rust, Python, Docker Compose, Cloudflare Pages and Tauri desktop releases, and OWASP knowledge for security reviews.

## Contents

- [Why](#why)
- [What a project gets](#what-a-project-gets)
- [How work flows](#how-work-flows)
- [Design principles](#design-principles)
- [Install](#install) · [Use](#use) · [Modules](#modules) · [Project additions](#project-additions)
- [How the kit is built and tested](#how-the-kit-is-built-and-tested) · [Writing templates](#writing-templates) · [Releasing](#releasing)

## Why

An AI coding agent is fast, but on its own it drifts: it starts the next thing before the last one is verified, edits files it shouldn't, guesses facts, and pins nothing. Setting up the guardrails by hand for each new repository takes a day, and every repository ends up a little different.

This kit makes that setup repeatable and keeps it current. Each lesson from a real project (a CI failure, a Dependabot surprise, a deploy pitfall) goes back into the kit as a template change or a rule, and every project takes it with `/dev-kit update`. [`CHANGELOG.md`](CHANGELOG.md) records them release by release.

## What a project gets

| Area | What is set up |
|---|---|
| **Plan for the agent** | `AGENTS.md` (commands, invariants, prohibitions), `SPEC.md` (behaviour), `TASKS.md` (ordered tasks with verification and an explicit human step), and a `next-task` skill that does exactly one task end to end |
| **Agent permissions** | `.claude/settings.json` from every module: source folders and the language's tools are allowed; reading secret files (`.env`, keys, `~/.ssh`, `~/.aws`), editing `AGENTS.md`, unpinned installs (`pnpm add`, `cargo add`, `uv add`), force-pushing and destructive commands are denied; a strict `.cc-safety-net/policy.json` for CC Safety Net, which parses each command before it runs |
| **CI** | One job per language (typecheck, lint, test, build, audit), Docker and Compose checks, a Grype scan of every image built, gitleaks over the whole history, zizmor over the workflows, CodeQL for every language in use |
| **Supply chain** | Exact dependency versions, a one-day minimum release age for npm and Python packages, GitHub Actions pinned to commit SHAs, Dependabot with cooldowns and ignore rules for runtime majors |
| **Repository** | Rulesets for `main` (changes only through squash-merged pull requests whose CI checks pass, no new high or critical CodeQL alert, signed commits, linear history, no force-push or deletion) and for `v*` tags (signed, never moved or deleted), a script that applies and reads back every GitHub setting, `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md` |
| **Delivery** | Cloudflare Pages deploys with a check that the live site is exactly the build; Tauri releases with checked versions, checksums, provenance and AppImage update information |
| **Security review** | With `security`: the OWASP skill for reviews while working, and `/security-audit` for a full audit before a release, reported privately and never fixing code on its own |
| **Recipes** | `docs/recipes.md`: watching CI after a push, Dependabot PR sequencing, rebasing without force-push, one pull request per task, releases, browser checks for UI tasks, Docker and Compose rules |

### Security in three layers

1. **While the agent works:** permission denies keep secret files and destructive commands out of reach, and CC Safety Net, if installed, parses every command before it runs and blocks the destructive ones the patterns miss.
2. **On every pull request:** gitleaks, CodeQL, zizmor over the workflows, the language's dependency audit, Grype over every image built, and Dependabot; `main` takes only squash-merged pull requests whose checks pass.
3. **Before a release:** with the `security` module, `/security-audit` maps the code, hunts per attack class, and keeps only the findings a second agent fails to disprove.

None of these is a security boundary on its own; they catch mistakes at three different moments, and the kit holds the third-party code it ships to the same standard ([`SECURITY.md`](SECURITY.md#third-party-code-in-the-kit)).

## How work flows

```mermaid
flowchart LR
    init["/dev-kit init<br/>decide stack and modules<br/>with the owner"] --> plan["AGENTS.md · SPEC.md<br/>TASKS.md"]
    plan --> task["next-task<br/>one task, small context"]
    task --> verify["verify<br/>task checks + repo checks"]
    verify -->|fails| task
    verify --> approve{"owner approves<br/>the commit?"}
    approve -->|yes| ship["signed commit, pull request,<br/>owner squash-merges"]
    ship --> task
    update["/dev-kit update<br/>kit improvements"] -.-> plan
```

The agent proposes, the owner decides: open questions become recorded decisions with their reason, a task is complete only after every check passes (and the owner has done its human step, if it has one), and nothing is committed without approval.

## Design principles

- **Decide with the owner.** `/dev-kit init` says what it found, explains each option with a recommendation, and writes nothing until the plan is approved.
- **Never overwrite.** The renderer only creates missing files; it reports the ones that differ, and `check --diff` shows how. Files a project rewrites (`AGENTS.md`, `SPEC.md`, …) are its own from then on.
- **Built from real projects.** A module is added when a project needs it and is built from what that project needed, not from guesses. Templates nobody uses go stale without anyone noticing.
- **Checks over documentation.** Where a rule can be checked (ports bound to `127.0.0.1`, versions that match a release tag, third-party actions outside the allowed list), a check enforces it instead of only writing it down.
- **Least privilege and pinned everything.** Workflow permissions are read-only unless a job needs more; every action, image and dependency is pinned and moves through Dependabot or a reviewed refresh.
- **No dependencies.** The renderer is one Node script using only the standard library; the installer is a Bash script that creates two symbolic links, and adds one pinned plugin only if you ask for it.

## Install

```bash
git clone https://github.com/o-kangal/dev-kit.git ~/Coding/dev-kit
~/Coding/dev-kit/install.sh --dry-run   # see what it would do
~/Coding/dev-kit/install.sh             # explains, checks requirements, shows the plan, asks
```

The installer creates two symbolic links and nothing else. Nothing is copied, downloaded or run as root:

- `~/.claude/skills/dev-kit` → `skills/dev-kit`, the `/dev-kit` skill;
- `~/.claude/CLAUDE.md` → `global/CLAUDE.md`, preferences that hold in every project.

`global/CLAUDE.md` holds my own preferences (for example, Claude talks to me in Turkish while everything in the repository stays English). In a fork, edit it before installing.

It first says what the kit is and checks the requirements (Node 22+ and git; gh and Docker are optional). Then it shows, for each link, whether it will be created, is already there, or replaces a file. A file of yours that is in the way is moved to `<name>.bak-<timestamp>`, never deleted. A link from an earlier install, into another copy of the kit or into a kit that has moved, is just pointed here again. Running it again on an installed system changes nothing. Nothing changes until you answer `y`. Without a terminal to answer in (CI, scripts), it stops unless you pass `--yes`. You can also start it from a file manager ("Run as a Program"): when the file manager opens a terminal for it, as GNOME Files does, the window stays open until you press Enter; when it doesn't, the installer reopens itself in the first terminal emulator it finds (Ptyxis, GNOME Console, GNOME Terminal, Konsole, Xfce Terminal or xterm), and with none of them installed a desktop notification says to run it from a terminal.

`git pull` in the kit updates both links. `./install.sh --uninstall` removes them after asking, and only if they point into this kit.

### CC Safety Net (optional)

The installer then offers [CC Safety Net](https://github.com/kenryu42/cc-safety-net), a Claude Code plugin that parses every command and file access before it runs and blocks destructive ones and reads of secrets, through `bash -c`, interpreters and reordered flags that the permission rules miss. It asks separately and installs nothing unless you answer `y` (or pass `--safety-net`). Claude Code installs it from `marketplace/`, the kit's own marketplace, which pins the plugin to the commit its v2.9.0 release published; the upstream marketplace follows a branch instead. The installer then checks the installed commit and feeds the hook a `git reset --hard`, which it must block. Running it again after `git pull` updates the plugin when the kit's pin has moved; `--uninstall` removes the plugin and the marketplace too. Projects commit the policy it applies, `.cc-safety-net/policy.json` (strict), and the kit applies the same one to itself; see "CC Safety Net" in the rendered `docs/recipes.md`. Its own `doctor` command looks only for the upstream copy and reports this one as not detected; the installer's self-test is the check.

## Use

In Claude Code, inside the project:

| Command | What it does |
|---|---|
| `/dev-kit init` (or "add the dev kit to this project") | Looks at the repository and walks you through the decisions: stack and modules, names and URLs, license, visibility. After you approve the plan it renders the templates, drafts the `TODO(dev-kit)` sections with you, and lists the GitHub and deploy steps for you to run. |
| `/dev-kit add <module>` / `remove <module>` | Changes the modules when the stack changes, for example from plain HTML to TypeScript, and merges the shared files (`ci.yml`, settings). |
| `/dev-kit update` | Summarizes the kit's changes since the project's version (`.dev-kit.json`), then merges them file by file, keeping the project's own changes. |
| `/dev-kit status` | Shows which kit files differ from the current templates. |

The renderer also works on its own:

```bash
node bin/dev-kit.mjs list
node bin/dev-kit.mjs init ../my-app --modules cloudflare-pages --var NAME=MyApp --var "DESCRIPTION=..." \
  --var REPO=o-kangal/my-app --var SITE_URL=https://my-app.example --var CF_PROJECT=my-app --dry-run
node bin/dev-kit.mjs init ../my-app --modules ts      # add a module later
node bin/dev-kit.mjs init ../my-app --remove ts       # drop one (files are reported, not deleted)
node bin/dev-kit.mjs check ../my-app --diff
```

## Modules

Modules come in layers that combine freely:

- **Language modules** (`ts`, `rust`, `python`) bring the checks for one language.
- **Deploy modules** (`cloudflare-pages`) publish a directory, whatever made it: plain HTML, a framework build, any language's output.
- **Runtime modules** (`compose`) run the project's services together: CI validates the Docker Compose file, keeps ports on `127.0.0.1` and secrets scoped per service, and builds and scans every image.
- **Release modules** (`tauri`) package and release an app: `tauri` builds a Tauri desktop app's Linux packages from a version tag, and brings `rust` and `ts` with it.
- **Review modules** (`security`) give Claude knowledge to review code against, the OWASP skill vendored from upstream at a pinned commit, and the kit's `/security-audit` for a full audit before a release.
- **Frameworks** (React, Astro, …) are not modules. The framework's own scaffolder sets them up, and their rules go into project skills.

So a plain HTML site is `cloudflare-pages` alone, an Astro site is `ts` + `cloudflare-pages`, and a Rust/WASM site is `rust` + `cloudflare-pages`.

A module is added when a real project needs it, built from what that project needed. Templates nobody uses go stale without anyone noticing.

| Module | Adds |
|---|---|
| `core` (always) | `AGENTS.md`, `SPEC.md`, `TASKS.md`, `.claude/skills/next-task`, `.claude/settings.json`, CI with gitleaks and zizmor, CodeQL, Dependabot for Actions, rulesets for `main` and `v*` tags, `docs/github-settings.md`, `scripts/apply-github-settings.sh`, `docs/recipes.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `README.md`, `.editorconfig`, `.gitignore`, `.gitleaks.toml`, `.cc-safety-net/policy.json` (strict) |
| `ts` | pnpm + strict TypeScript: `tsconfig.json`, `eslint.config.js`, `.npmrc`, `pnpm-workspace.yaml` (strict release age); optional Prettier (`PRETTIER`); CI job (typecheck, lint, test, build, audit); Dependabot for npm |
| `rust` | CI job (fmt, clippy, test, cargo deny); `deny.toml`; Dependabot for Cargo |
| `python` | uv + Python: a seed `pyproject.toml` in `PY_DIR` (exact pins, one-day `exclude-newer`, ruff, strict mypy with optional pydantic plugin, pytest); CI job (ruff, mypy, pytest, pip-audit); Dependabot for uv; CodeQL for Python |
| `compose` | Docker Compose: CI validates `COMPOSE_FILE` with `.env.example`, rejects ports beyond `127.0.0.1` and `env_file`, and builds and scans every image with Grype (with `DOCKER_DIRS`, Dependabot also updates the Dockerfiles); Dependabot for the file's images; project-owned seeds for an allowlist `.dockerignore` and `.env.example`; `docker compose` permissions without `down -v` |
| `tauri` (requires `rust`, `ts`) | `.github/workflows/release.yml`: a `v*` tag builds AppImage, deb and rpm on Ubuntu 22.04 and drafts a GitHub Release, after checking the version in `tauri.conf.json`, `Cargo.toml` and `package.json` against the tag and a dated `CHANGELOG.md` section (the release notes); `SHA256SUMS`, build provenance while public, AppImage update information with a checked `.zsync`; optional signed updater files and `latest.json` (`TAURI_UPDATER`); a dry run by hand. CI's Rust job installs the system libraries in `.github/tauri-packages.txt` from a cache |
| `security` | `.claude/skills/owasp-security`: OWASP Top 10:2025, ASVS 5.0 and the LLM and Agentic Top 10 (2026), with a review workflow, per-language pitfalls and a config and supply-chain reference; vendored unchanged from [agamm/claude-code-owasp](https://github.com/agamm/claude-code-owasp) (MIT) at the commit `pins.json` records, denied to edits, updated through the kit. `.claude/skills/security-audit`: `/security-audit` maps the code and a threat model, hunts per area and attack class with a local proof for each candidate, has a fresh agent try to disprove every one, and writes the report to the git-ignored `docs/private/security/`; it never changes code, and confirmed findings become `TASKS.md` tasks once you approve them |
| `cloudflare-pages` | Deploy of `DIST_DIR` to Cloudflare Pages from CI after every check passes on `main`, with an optional `BUILD_COMMAND`; wrangler through `npx`, so no `package.json` is needed; a CI job that checks the published folder when there is no `ts`; a post-deploy check that the live page is exactly the built one; `docs/deploy.md` |

Files a project rewrites after setup (`AGENTS.md`, `SPEC.md`, `TASKS.md`, `README.md`, …) are listed as `owned` in their `module.json`. `check` skips them unless you pass `--all`. It also counts, without listing, files that differ only in action pins (the commit SHA and tag comment Dependabot bumps); `--all` lists them too.

A TypeScript package outside the repository root sets `TS_DIR` (for example `frontend`). The paths in `tsconfig.json`, `eslint.config.js` and the permissions follow it; the root holds a pnpm workspace whose scripts delegate to the package.

## Project additions

Permissions and third-party actions a project needs beyond its modules go in `.dev-kit.json`. They are merged into `.claude/settings.json` and the allowed list in `docs/github-settings.md`, so `check` doesn't report them as differences and updates keep them:

```json
{
  "project": {
    "permissions": { "allow": ["Edit(backend/**)", "Bash(uv *)"], "deny": ["Bash(uv add *)"] },
    "actions": ["owner/repo@*"]
  }
}
```

`check` also lists any third-party action in the project's workflows that this list and the modules don't cover, since GitHub would block it.

## How the kit is built and tested

```text
bin/dev-kit.mjs         the renderer: list, init, check (Node standard library only)
modules/<name>/         one directory per module
  module.json           variables, requirements, CodeQL languages, allowed actions, owned files
  settings.json         permission fragment, merged into .claude/settings.json
  dependabot.yml        Dependabot fragment, merged into .github/dependabot.yml
  files/                templates, rendered to the same path in the project
skills/dev-kit/         the /dev-kit skill (init, add, remove, update, status)
global/CLAUDE.md        preferences for every Claude Code session
install.sh              links the skill and the preferences into ~/.claude; optionally installs CC Safety Net
marketplace/            the Claude Code marketplace that pins CC Safety Net
scripts/                render every combination, refresh and check pins
pins.json               pins Dependabot can't see: images, tools, seed packages, vendored files
tests/                  node --test suites for the renderer and the installer
```

Every push runs the tests, renders every combination of the optional modules (plus the variables that add jobs) and lints each rendered project's workflows with actionlint and zizmor, so a template change that breaks one combination fails CI. SkillSpector scans every skill in the kit, and third-party code follows the rules in [`SECURITY.md`](SECURITY.md#third-party-code-in-the-kit). Workflows that build or check real artifacts (Compose rules, Tauri releases) are also run end to end before they ship, on a scratch project with real Docker and a real Tauri build.

## Writing templates

Every file under `modules/<name>/files/` lands at the same path in the project.

- `{{VAR}}` is replaced by a variable. Names are upper case, so GitHub's `${{ github.ref }}` is left alone. A module declares its variables in `module.json` (`description`, optional `default`, optional `pattern` that a value must match). `DATE`, `YEAR`, `DEV_KIT_VERSION`, `CODEQL_LANGUAGES` and `ALLOWED_ACTIONS` are filled automatically from the enabled modules.
- `{{#ts}}` … `{{/ts}}` keeps lines only when `ts` is enabled, and `{{^ts}}` … `{{/ts}}` only when it isn't. With an upper-case name (`{{#BUILD_COMMAND}}`) the block depends on whether the variable is empty. A marker goes on its own line, or opens and closes within one line. Blocks nest.
- `settings.json` and `dependabot.yml` next to `module.json` are fragments, rendered like any template and then merged into `.claude/settings.json` and `.github/dependabot.yml`.
- `module.json` also takes `requires`, `codeql` (CodeQL languages), `actions` (third-party actions to allow), `owned`, `when`, which renders a file only while a variable is set or a module is enabled (`{ ".prettierrc.json": "PRETTIER" }`; a list needs all of them, `"compose|DOCKER_DIRS"` either), and `paths`, which places a file at a templated path (`{ "pyproject.toml": "{{#PY_DIR}}{{PY_DIR}}/{{/PY_DIR}}pyproject.toml" }`). A variable with `"default": ""` may stay empty. Use `requires` only when a module cannot work without another one, not because the first project that used it had both.

A new module is a new directory. Add a test case if it changes `ci.yml`, then run `node --test`.

## Releasing

1. `node scripts/refresh-pins.mjs --write` moves the action pins in `modules/` to the newest release of their major version that is at least a day old; Dependabot doesn't look inside templates. It also reports what else is behind in `pins.json`: images, tools, seed packages and vendored files. Update those by hand after reading the release notes or the upstream diff (an image with its new index digest from `docker buildx imagetools inspect`), and record the new version in `pins.json`. The Pins workflow runs the same check every Monday and fails, which sends an email, when something is behind.
2. `node --test`, and actionlint over `node scripts/render-all.mjs rendered` (CI does both).
3. Bump `VERSION` and date the `CHANGELOG.md` section in a `release/X.Y.Z` pull request; after it is merged and CI is green on `main`, tag the merged commit `vX.Y.Z`.

Changes reach the kit's own `main` the way they reach a project's: one branch and pull request per change, squash-merged once CI passes. `.github/rulesets/main.json` is the kit's ruleset, applied with `gh api -X PUT repos/o-kangal/dev-kit/rulesets/<id> --input .github/rulesets/main.json`.

## License

[MIT](LICENSE)
