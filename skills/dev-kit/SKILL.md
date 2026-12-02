---
name: dev-kit
description: Set up a project with the dev-kit development system (AGENTS.md, SPEC.md, TASKS.md, the next-task skill, Claude permissions, CI with gitleaks and CodeQL, Dependabot, rulesets, security docs, optional TypeScript / Rust / Python / Docker Compose / Cloudflare Pages / Tauri / security review modules) together with the user, deciding every choice with them; add or remove modules later; or update a project to the newest kit. Use when the user says "/dev-kit", "add the dev kit to this project", "set up our workflow here", "bootstrap this project", "start a new project", "update the dev kit", or starts work in a repository without AGENTS.md and TASKS.md.
argument-hint: "init | add <module> | remove <module> | update | status"
---

# dev-kit

The kit lives in its own repository (o-kangal/dev-kit). This skill is a symlink into it, so find the kit's root first and use its script for every file it renders:

```bash
KIT=$(dirname "$(dirname "$(readlink -f ~/.claude/skills/dev-kit)")")
node "$KIT/bin/dev-kit.mjs" list
```

The script renders templates and never overwrites an existing file. Your part is everything that needs judgement, and **the user makes every choice with you**: you investigate, explain, recommend; they decide. Nothing is written to the project before they have approved the plan.

Mode: `$ARGUMENTS`. Without one, use `update` if the project has `.dev-kit.json`, else `init`. "Add the dev kit to this project" means `init`.

Before any mode, check the kit is current: `git -C "$KIT" fetch -q && git -C "$KIT" status -sb`. If it is behind, say so and offer `git -C "$KIT" pull --ff-only`.

## How to decide things with the user

These rules hold for every choice in this skill:

- **Say what you found first.** Each question starts from what you saw in the repository ("there is a `package.json` with Vite 5 and no tests"), so the user decides on facts, not on a form.
- **Explain each option in one or two lines**: what it adds, what it costs, what it rules out later. Mark your recommendation and give the reason that applies to *this* project. Recommendations are proposals; never pick silently, even when one answer seems obvious.
- **Small rounds, by topic**, at most four questions each (AskUserQuestion), in the order below. Later questions depend on earlier answers, so don't ask them all at once. A free-text answer, a "not sure" or a counter-question is normal: discuss it, then ask again.
- **Unknown is a valid answer.** If a decision isn't ripe (the framework of a rewrite, say), set up only what doesn't depend on it, record it as an Open Decision in TASKS.md, and tell the user how to add the rest later (`/dev-kit add <module>`).
- **Never invent facts.** Names, URLs, domains, dates, claims in docs: ask.
- Talk in the user's language; files are written in English.

## init

### 1. Investigate, then open the conversation

Find out what is already there, without changing anything:

- `git remote get-url origin`, `git log --oneline | head -20`, `git status`, `ls -a`, the README.
- Stack: `package.json` (dependencies, scripts, `packageManager`), lockfiles, `Cargo.toml`, other manifests (`pyproject.toml`, `go.mod`, …), plain HTML/CSS/JS, the build output directory.
- Deployment: Cloudflare (`wrangler.toml`, a Git integration mentioned in docs), workflows in `.github/`, a domain in the code or README.
- Existing `AGENTS.md`, `SPEC.md`, `TASKS.md`, `CLAUDE.md`, `.claude/`, `.github/`: the script keeps them; their content is merged in step 5.
- `node "$KIT/bin/dev-kit.mjs" list` for the modules and their variables.
- Git readiness: whether this is a repository yet, and the effective `user.email`, `commit.gpgsign`, `gpg.format` and `user.signingkey`. Check them before anything is committed.
- Tools the likely stack needs, even when the kit has no module for it (`command -v pnpm cargo uv docker gh`). Report what is missing; never install it for the user.
- Existing documents that would be published (plans, notes, drafts). Read them, not only the git history, and flag personal content such as CVs, job search notes, contacts or private plans, quoting where it is. The user decides what stays out; the kit's `.gitignore` already ignores `docs/private/` for this.

Then give the user a short picture: what the project is today, what the kit would add, which files would be kept and merged, and the decisions ahead. Ask whether to continue.

### 2. Decide the stack and the modules

Explain the three layers, because this is where the choice usually goes wrong:

- **Language modules** (`ts`, `rust`, `python`) bring the checks for that language: types, lint, tests, dependency policy, a CI job.
- **Deploy modules** (`cloudflare-pages`) publish a directory and don't care how it was made: plain HTML, a framework build, any language's output. They take a build command and an output directory.
- **Runtime modules** (`compose`) run the project's services together, whatever languages they are written in: `compose` checks and builds a Docker Compose setup in CI.
- **Release modules** (`tauri`) package and release an app: `tauri` builds a Tauri desktop app's Linux packages from a version tag. It needs `rust` and `ts`, which it enables by itself.
- **Review modules** (`security`) add knowledge rather than checks: `security` brings the OWASP skill (`.claude/skills/owasp-security`), which Claude loads when it reviews code for security or writes authentication, input handling, crypto, config, CI or LLM features. Recommend it for anything that handles users, data, money or an LLM. It is vendored from upstream unchanged and denied to edits; changes to it come with kit updates. The module also brings `/security-audit`, which the user runs (it never starts on its own), for example before a release: a full audit whose report stays in the git-ignored `docs/private/security/` and whose confirmed findings become tasks after approval.
- **Frameworks** (React, Astro, Svelte, …) aren't kit modules. The project is scaffolded by the framework's own tool (`pnpm create vite`, `pnpm create astro`); its specific rules can become a project skill later. If the stack itself is still open (a rewrite in another framework or language), discuss it now, or leave it as an Open Decision and choose only the modules that hold either way.

Questions in this round: the modules (multi-select, with a recommendation built from step 1). If the modules a project needs don't exist in the kit (Go, another host), say so, set up `core`, and offer to add the module to the kit afterwards ("Changing the kit itself").

### 3. Decide the details

Only what the chosen modules need, each with a proposed value from step 1:

- `NAME`, `DESCRIPTION`, `REPO`.
- `DOCKER_DIRS`, when the project has Dockerfiles: the directories that hold one (`backend frontend`, or `.`). Dependabot updates their base images, with majors (and Python or nginx minors) ignored, and CI builds every image. Without `compose`, CI builds each directory as its own context, so a Dockerfile built from a parent context needs `compose`; with it, CI builds through Compose and the list only feeds Dependabot. Base images are pinned as exact tag plus the index digest (`docker buildx imagetools inspect <tag>`, the top `Digest:`).
- For `compose`: `COMPOSE_FILE`, the Compose file's name at the repository root (`compose.yaml` by default; keep an existing `docker-compose.yml` as it is). CI validates it with `.env.example`, fails on a port published beyond `127.0.0.1` and on `env_file`, and builds every image; Dependabot updates its `image:` lines. Go through the rules in `docs/recipes.md` ("Compose") with the user, and for an existing file list what would fail before the first push. The kit seeds two project-owned files: `.env.example`, which must name every variable the Compose file requires, with placeholders, and an allowlist `.dockerignore` (`*`, then `!` entries) at the root. A root build context gets nothing until its `!` entries are filled in, so plan them with the Dockerfiles; an existing `.dockerignore` is kept, and if it isn't an allowlist, suggest converting it. The permissions allow `docker compose` config, build, up, ps, logs and down, and deny `down -v` and volume removal, which delete data.
- For `ts`: `TS_DIR`, left empty when the package is at the repository root. With a subdirectory (`frontend`), the root needs a pnpm workspace whose scripts delegate to it, because CI and AGENTS.md run from the root; plan that for the first task. The kit seeds `pnpm-workspace.yaml` (strict one-day release age, `allowBuilds`, the `packages` entry for `TS_DIR`); it is project-owned from then on.
- For `ts`: `PRETTIER` (`true` or empty). With it, the kit adds `.prettierrc.json` (single quotes, 100 columns; the project may change it) and a `.prettierignore` that lists every file the kit renders, so formatting never makes `check` report them. The project adds `prettier` as a devDependency, `"format": "prettier --write ."`, and `prettier --check .` to its `lint` script, both run from the repository root, so CI enforces it without a change to `ci.yml`. Project-owned files (`AGENTS.md`, `SPEC.md`, …) are formatted once by the user, since `AGENTS.md` is read-only for agents.
- For `ts`, pitfalls for the first task: TypeScript stays on 6.0.x until typescript-eslint supports 7 (its peer range, `npm view typescript-eslint peerDependencies`); with Vite, `src/vite-env.d.ts` (`/// <reference types="vite/client" />`) is needed, because `noUncheckedSideEffectImports` is on by default and `import './style.css'` fails without it; a dependency that runs install scripts (`esbuild`, `workerd`) needs an `allowBuilds` entry; and after setting `packageManager`, run a plain `pnpm install` with the pinned pnpm and check that `pnpm-lock.yaml` has a `packageManagerDependencies` section, or CI's frozen install fails with `ERR_PNPM_FROZEN_LOCKFILE_WITH_OUTDATED_LOCKFILE` while everything passes locally.
- For `python`: `PY_DIR` (empty at the repository root, else e.g. `backend`) and `PYDANTIC` (`true` turns on pydantic's mypy plugin). The kit seeds a project-owned `pyproject.toml` there: exact dev pins, `package = false`, `exclude-newer = "1 day"` (pnpm's release age for uv; the lock stores the span, so it doesn't age), and ruff, strict mypy and pytest settings. Fill its name and `requires-python` with the user. CI runs `uv sync --locked`, which fails until `uv.lock` exists, so the first task creates it with `uv lock`. Pitfalls for the plan:
  - Tests read only the variables they need from `.env` (`dotenv_values(path).get(name)`), never `load_dotenv()` of the whole file: CI has no `.env`, so a leak of real keys into tests only shows on machines that hold them.
  - A Python directory beside `PY_DIR` (evals, scripts) that runs in its environment gets its own tool config, is added to `testpaths` and `pythonpath`, and goes into the CI ruff and mypy steps; pytest reads its config from the paths it is given, so without that its tests fail to import, and its code reaches `main` unlinted.
  - Framework quirks (for example which HTTP client FastAPI's `TestClient` wants in the installed version) are checked against the installed packages, not assumed.
- For `cloudflare-pages`: `SITE_URL`, `CF_PROJECT`, `BUILD_COMMAND` (empty for files deployed as they are) and `DIST_DIR`. A site without a build needs its pages in their own folder, never the repository root, which would publish `.git` and the docs. If that means moving files, say so here. `FUNCTIONS` (`true` or empty) when the site has, or will soon have, Pages Functions; they live in `functions/` at the repository root, because wrangler reads them from the directory it deploys from. `docs/deploy.md` lists the Pages pitfalls (unknown paths answered with the home page, `HEAD` on Functions, `_headers` and Functions); go through the ones that apply when planning the tasks.
- For `tauri`: `TAURI_DIR`, the directory holding `src-tauri` and the `package.json` with `@tauri-apps/cli` (empty at the repository root, else e.g. `apps/desktop`), and `TAURI_UPDATER` (`true` when the app uses Tauri's updater plugin). Linux only (AppImage, deb, rpm); say so when the user also wants macOS or Windows, and record it as an Open Decision rather than guessing those builds. Go through `docs/recipes.md` ("Desktop releases") with the user: versions in three files with a dated CHANGELOG section, a `productName` without spaces, the first release with AppImage update information. With `TAURI_UPDATER`, the user creates the signing key pair and the two secrets; the private key needs a backup, since losing it ends updates for every installed copy. `.github/tauri-packages.txt` (project-owned) lists the system libraries for the build and CI's Rust job; add the ones the app's plugins need.
- **License**: MIT (permissive), AGPL-3.0 (changes must stay open, also when run as a service), or none (all rights reserved). For a site or portfolio, also ask whether the content (texts, images, CV) stays all rights reserved while the code is MIT.
- **Visibility**: public (free rulesets, CodeQL, secret scanning; everything in history becomes visible, including commit email addresses, so check it for personal data first) or private. For public, when the effective `user.email` is a personal address, recommend the GitHub noreply address in this repository's local config. When an existing repository goes public, walk through "Making the repository public" in `docs/github-settings.md` with the user first.

### 4. Agree on the plan, then render

Show the plan in one message: modules, variables, license, the files that will be created, the ones that will be kept and how they will be merged, the files that will move, and whether `git init` is needed. Say so when a language module is chosen before its manifest exists: the CI job fails until `package.json` or `Cargo.toml` arrives (and with `compose`, the `docker` job until the Compose file does), and so does Dependabot's update job for that language (`dependency_file_not_found`), so the setup commit and the task that creates it should be pushed together. Don't make the job conditional to hide this. Dependabot PRs opened while `main` was red keep their failing run: after `main` is green, comment `@dependabot rebase` on each before merging.

Ask for an explicit go-ahead. If there is no repository yet, run `git init -b main`. Move personal content into `docs/private/` before the first commit, and confirm with `git check-ignore` after rendering. Then show the dry run and render, without permissions first, because they deny edits to `AGENTS.md`, which you fill next:

```bash
node "$KIT/bin/dev-kit.mjs" init . --modules <a,b> --var NAME=... --var "DESCRIPTION=..." --var REPO=... --dry-run
node "$KIT/bin/dev-kit.mjs" init . --modules <a,b> --var ... --no-settings
```

`init` records the modules and variables in `.dev-kit.json`; later runs read them from there.

### 5. Fill the project-specific parts, with the user

`grep -rn "TODO(dev-kit)" .` lists them. Draft each from the code, the existing docs and the conversation, show the draft, and adjust it with the user. Ask where you would otherwise guess.

- **AGENTS.md:** stack with versions, directory layout, the real commands (match `package.json` scripts), invariants and project guardrails. Ask the user which rules matter most to them; those are the invariants. Keep the Task Execution Protocol section.
- **SPEC.md:** purpose, scope, flows, numbered business rules. A short SPEC is fine for a small project; don't pad it.
- **TASKS.md:** an existing plan is converted to the kit's format (Status line, Type, Human Step, Read-Only Context Files, Target Files, Step-by-Step Instructions, Verification, Dependency Graph) without changing its content or order; show the result. Otherwise draft the plan with the user. Set Human Step wherever only the owner can finish a task (hand verification, external setup). For each feature task, ask which routes, screens or commands must use the feature and write them under Entry Points, so a capability isn't built and then never reached. Decisions left open in steps 2–3 go under Open Decisions, each naming the task it must be resolved before.
- Content from kept files (an old `CLAUDE.md`, a hand-written README) moves into the matching new section; say what moved where. Remove a project `CLAUDE.md` only with approval.
- **SECURITY.md:** the Scope section, what the project protects.
- **LICENSE:** `gh api licenses/<key> --jq .body`, with the year and name placeholders (`[year]`, `[fullname]`, …) replaced by the current year and git `user.name`; a `"license"` field in `package.json` if there is one.

### 6. Permissions and project skills

Explain what `.claude/settings.json` will allow and deny (from `"$KIT"/modules/*/settings.json`), in particular that `AGENTS.md` becomes read-only for agents. Ask whether the project needs other rules (source folders other than `src/**`, `tests/**`, or commands such as a language's package manager). Record them in `.dev-kit.json`, never in `.claude/settings.json` directly, so `check` stays quiet and updates keep them. The same field lists third-party actions the project adds:

```json
"project": { "permissions": { "allow": ["Edit(backend/**)"], "deny": [] }, "actions": ["owner/repo@*"] }
```

Then render again to add the file: `node "$KIT/bin/dev-kit.mjs" init .`. `init` never overwrites, so when `project.actions` is set, first remove the two files that list the allowed actions and are still unedited, `rm docs/github-settings.md scripts/apply-github-settings.sh`, so they are rendered with the project's actions. After this, `.dev-kit.json` is read-only for agents; later changes go to the user as a diff.

Suggest domain skills for `.claude/skills/` where the project has rules the task text can't carry (for example an audit of its encryption code, or how to write a database migration); write them only if the user wants them now.

### 7. Verify

- `grep -rn "TODO(dev-kit)" .` → only the ones you reported as open.
- Workflows lint clean: `docker run --rm -v "$PWD:/repo" -w /repo docker.io/rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667 -color=false` (skip with a note if Docker is missing).
- `node "$KIT/bin/dev-kit.mjs" check .` → nothing differs or is missing, and no action is unlisted.
- `git add -n .` → no `docs/private/`, secrets or build output.
- JSON files parse (`jq . .claude/settings.json`).

### 8. Report and hand over

Report: modules, files created and kept, what you filled, what is still open. Then the **user steps**, in this order, which you don't run because they change things outside the repository or the user's identity:

1. Before the first commit: commit identity and SSH signing, if `git config commit.gpgsign` isn't `true` or a public repository would record a personal email address. Prefer the repository's local config, and give the exact commands from `docs/github-settings.md`. The `main` ruleset rejects unsigned commits.
2. Tools reported missing in step 1.
3. Without a remote: the filled-in command, with the description and, if there is one, the site URL: `gh repo create <REPO> --public|--private --source=. --remote=origin --description "<DESCRIPTION>" --homepage <SITE_URL>`.
4. `docs/deploy.md` one-time setup when `cloudflare-pages` is enabled.

Propose one conventional commit (`chore: set up dev-kit <version>`) and wait for approval. This first commit goes straight to `main`. If pushing to `main` deploys (an existing Git integration), say so before pushing.

Then the last user step: `! bash scripts/apply-github-settings.sh`, which applies `docs/github-settings.md` and reads it back (the public-only settings, rulesets included, once the repository is public; rerun it after making it public, as in "Making the repository public"). Before it, say in 1–2 sentences what it changes. It comes after the first push because the `main` ruleset accepts changes only through pull requests: from then on every task goes through one ("One pull request per task" in `docs/recipes.md`).

The project now has `.cc-safety-net/policy.json`, which only takes effect with the CC Safety Net plugin. If `claude plugin list` doesn't show `cc-safety-net@dev-kit`, say so once and give the command that installs it at the kit's pin: `"$KIT/install.sh" --safety-net` (the user runs it; never the plugin's own `npx cc-safety-net install`, which fetches an unpinned copy).

## add / remove

For a project that already has `.dev-kit.json`, when the stack changes (moving from plain HTML to TypeScript, a Rust part, a new host):

1. Discuss the change as in steps 2–3 of init: what the module brings, which variables it needs, what it changes in shared files (`ci.yml`, `dependabot.yml`, `.claude/settings.json`).
2. `node "$KIT/bin/dev-kit.mjs" init . --modules <name> --var ... --dry-run`, then without `--dry-run` (or `--remove <name>`).
3. New files are created; shared files that change are **kept** and listed. Merge them with `check --diff`, keeping the project's own changes. After a removal, the script lists files only the removed module rendered; delete them only with the user's approval.
4. Update AGENTS.md commands with the user (agents can't edit it), verify as in init step 7, propose `chore: add <module> from dev-kit`.

## update

1. Read the kit's `CHANGELOG.md` from the project's version (`.dev-kit.json`) to the kit's `VERSION` and summarize what changed.
2. `node "$KIT/bin/dev-kit.mjs" check . --diff` shows every kit-managed file that differs from the new templates, and the missing ones.
3. For each difference: **template change** (take it), **project customization** (keep it; permissions and actions move to `project` in `.dev-kit.json`), or both (merge by hand, keeping the project's additions). Go through the non-obvious ones with the user. Project-owned files (AGENTS.md, SPEC.md, TASKS.md, …) aren't compared; apply a structural change the CHANGELOG names to them by hand. Changes to `AGENTS.md` go to the user as a diff. Files that differ only in action pins are counted, not listed; in any diff, keep the project's pin where it is newer than the kit's (Dependabot moved it), never take the kit's older one.
4. `node "$KIT/bin/dev-kit.mjs" init .` creates missing files and records the new kit version.
5. Verify as in init step 7, report, propose `chore: update dev-kit to <version>`, wait for approval.

## status

Run `check .` and report the project's kit version, the kit's version, and what differs. Change nothing.

## Changing the kit itself

When a project shows that a template is wrong or missing something general (a language or host the kit doesn't have yet), offer to fix it in the kit (`$KIT`), not only in the project. Build a new module from what the real project needed, not from guesses. Edit the templates, add a `CHANGELOG.md` entry, run `node --test` in the kit, and bump `VERSION` for a release. The kit follows the same commit approval rule.
