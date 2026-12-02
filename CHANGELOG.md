# Changelog

All notable changes to the kit. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Projects record the version they were set up with in `.dev-kit.json`; `/dev-kit update` reads this file from there.

## [0.4.0] - 2026-12-02

Projects take the kit-managed changes with `/dev-kit update`; entries that name project-owned files (`AGENTS.md`) are applied by hand. Action pins are unchanged: the newer `actions/setup-node` v7.2.0 and `astral-sh/setup-uv` v10.4.1 (and uv 0.13.11) were still younger than a day and wait for the next update.

### Added

- `install.sh` started from a file manager ("Run as a Program") stays readable. When the file manager opens a terminal for it (GNOME Files does), the window no longer closes the moment the installer ends: it waits for Enter. When the file manager starts it without one, it reopens itself in the first terminal emulator found (Ptyxis, GNOME Console, GNOME Terminal, Konsole, Xfce Terminal, xterm) and waits there; with none installed, a desktop notification (`notify-send`) says to run it from a terminal. It never reopens under CI or Claude Code, or when its output goes to a pipe or a file. The new `--wait` option keeps any run open until Enter.
- New `compose` module for Docker Compose projects. CI's `docker` job validates `COMPOSE_FILE` (default `compose.yaml`) with the variables of `.env.example`, fails on a port published beyond `127.0.0.1` and on `env_file`, and builds every image through Compose, so Dockerfiles built from the repository root are covered too. Dependabot gets a `docker-compose` entry for the file's `image:` lines, with the same ignore rules as `docker`. Project-owned seeds: an allowlist `.dockerignore` and `.env.example`. Permissions allow `docker compose` config, build, up, ps, logs and down, and deny `down -v` and volume removal. `docs/recipes.md` gains "Compose" (ports, per-service variables, healthchecks, least privilege, data), and `AGENTS.md` gains the Compose commands and two guardrails; `AGENTS.md` is project-owned: apply those by hand.
- New `tauri` module (requires `rust` and `ts`) for Tauri desktop apps, Linux only. `.github/workflows/release.yml` builds AppImage, deb and rpm on Ubuntu 22.04 from a `v*` tag and drafts a GitHub Release. It first checks the tag against the version in `tauri.conf.json`, `Cargo.toml` and `package.json` and requires a dated `CHANGELOG.md` section, which becomes the release notes. It adds `SHA256SUMS` (checked again before publishing), build provenance while the repository is public, and AppImage update information for AppImage managers, with checks of the embedded information, the desktop file's version and the `.zsync`. With `TAURI_UPDATER`, it signs the updater files and writes `latest.json`. Started by hand, it is a dry run. CI's Rust job installs the system libraries listed in the project-owned `.github/tauri-packages.txt` from a cache, so a stalled Ubuntu mirror doesn't hold it up. `docs/recipes.md` gains "Desktop releases", and `AGENTS.md` the desktop commands (project-owned: apply by hand).

### Changed

- `DOCKER_DIRS` now means the directories that hold a Dockerfile. Without `compose`, CI builds each one as its own context, as before; with `compose`, the one `docker` job builds through Compose and `DOCKER_DIRS` only tells Dependabot where the Dockerfiles are.

## [0.3.0] - 2026-12-02

Projects take the kit-managed changes with `/dev-kit update`; entries that name project-owned files (`AGENTS.md`, `README.md`, `TASKS.md`, `CONTRIBUTING.md`, `docs/github-settings.md`, `docs/deploy.md`) are applied by hand.

### Added

- New `python` module: uv, ruff, strict mypy (pydantic plugin with `PYDANTIC`), pytest and pip-audit; a project-owned `pyproject.toml` seed in `PY_DIR` with exact pins, `package = false` and `exclude-newer = "1 day"`; a CI job, Dependabot for uv, CodeQL for Python, Python caches in `.gitignore`, commands and a no-`uv add` guardrail in `AGENTS.md`. It starts from what a first real project needed and grows with the next ones. `module.json` gains `paths`, which places a file at a templated path.
- `DOCKER_DIRS` (core, optional): the directories that hold a Dockerfile. It adds a `docker` CI job that builds every image (deploy waits for it) and a Dependabot `docker` entry that ignores base-image majors and Python and nginx minors. `docs/recipes.md` gains "Docker images" (index digests, Dependabot PRs, inputs Dependabot never touches, an allowlist `.dockerignore`), and `node-version` inputs carry a "keep in step" comment.
- `scripts/apply-github-settings.sh` (new, kit-managed): applies every setting of `docs/github-settings.md` in one run (public-only ones only while public), updates rulesets instead of adding them twice, and reads everything back; `--check` only reads. `docs/github-settings.md` gains "Making the repository public": a history check (secrets, addresses, names), then the switch and the script. Apply that section to existing projects by hand.
- `docs/recipes.md` (new, kit-managed): watching CI after a push (full SHA, every workflow, superseded runs), Dependabot PRs (sequencing, rebasing after a red `main`, one advisory turning every PR red, ignore rules), rebasing without force-push, releases on a branch with an explicit squash subject, cleaning up squash-merged branches and stale worktrees, moving to a new Node major. `next-task` watches CI after every push and points to the recipes.
- `docs/recipes.md`: "Checking a page in a browser", a `playwright-core` script run from a temporary directory with Playwright's cached Chromium: screenshots per width and theme, page errors, CSP violations, horizontal scroll and keyboard focus. `next-task` uses it for tasks that change a page.
- `ts`: optional `PRETTIER`: `.prettierrc.json` (project-owned) and a generated `.prettierignore` listing every file the kit renders. `module.json` gains `when`, which renders a file only while a variable is set.
- `cloudflare-pages`: optional `FUNCTIONS` allows `functions/**` and, with `ts`, adds a project-owned `functions/tsconfig.json` typed with `@cloudflare/workers-types`. `.gitignore` ignores `.wrangler/`. `check-live.mjs` also checks the headers `_headers` sets for every path. `docs/deploy.md` gains the current API-token steps with an expiry, "Pitfalls" (unknown paths answered with `index.html`, `*.pages.dev` unreachable locally, the local Cache API) and, with `FUNCTIONS`, how Functions handle headers, methods and unknown API paths. `docs/deploy.md` is project-owned: apply these by hand. `module.json`'s `when` also takes a list, including module names.

### Changed

- `check` treats a file that differs from the template only in action pins (the `uses:` ref and its tag comment) as current, so Dependabot's pin bumps don't show up as differences. The summary counts these files; `--all` lists them, and `--diff --all` shows their diff. `init` keeps such files without reporting them.
- `docs/github-settings.md` is project-owned: each project fills in its "Applied" table, so `check` no longer compares it. Template changes to it, including the allowed list after adding to `project.actions`, show up only with `check --all`.
- `next-task`: decisions that come up inside a task become resolved Open Decisions with their reason; decisions that depend on prices or quotas cite the provider's current pages; probe a library or database before designing around it; tests over a shared list loop over the exported constant; scratch work goes into a fresh temporary directory; suggest one real-data run after the tests; the status line changes only after every check passed; a task's Human Step or steps may change when the owner approves it; the report lists changed test expectations and recorded decisions; a new "Facts in reports and docs" section (read code before describing it, check what a released artifact was built from, search for absences with spelling variants, explain every `!` command). Projects take it with `/dev-kit update`.
- `next-task`: "Files you may not edit" — a change to `AGENTS.md`, `.dev-kit.json`, a skill or a refused `SPEC.md` goes to the owner as one explained command with the new text inside it (`perl -0pi … or die`, or a heredoc), tried on a copy first and committed with the code it describes. "Independent agent review" — two fresh reviewer agents per round with versioned instructions, every finding verified, the owner decides only conflicts, up to four rounds.
- Templates: `AGENTS.md` forbids loading the whole `.env` in tests and gains "Testing Conventions" (`tests/fixtures/`, loops over shared constants, named expectation changes); `README.md` separates "What works today" from "What comes next"; `TASKS.md` tasks get an **Entry Points** field, which `next-task` verifies and init asks about; `CONTRIBUTING.md` shows an HTTPS clone; `docs/github-settings.md` explains removing a wrong `v*` tag. `AGENTS.md`, `README.md`, `TASKS.md`, `CONTRIBUTING.md` and `docs/github-settings.md` are project-owned: apply these by hand.
- After adding to `project.actions`, re-render `scripts/apply-github-settings.sh` (delete it, run `init`) or merge it with `check --diff`; init's permissions step does this for the first render.
- `/dev-kit init`: the first-push warning covers Dependabot's update job and the `@dependabot rebase` its PRs need afterwards; the `gh repo create` line comes filled in with description and homepage; the settings step runs the script.
- New dependencies: pick a version at least a day old (`npm view <pkg> time`), in `next-task` and the `ts` guardrail in `AGENTS.md` (apply by hand).
- `ts`: seeds a project-owned `pnpm-workspace.yaml` with `minimumReleaseAge: 1440` and `minimumReleaseAgeStrict: true` (pnpm's built-in default is not strict and adds too-new versions to `minimumReleaseAgeExclude` silently), `allowBuilds`, and `packages` for `TS_DIR`. `Edit(pnpm-workspace.yaml)` and `Edit(*.html)` at the package root are allowed. ESLint ignores `.wrangler/`, `.venv/` and `tests/fixtures/`, and `tsconfig.json` excludes `tests/fixtures`. Dependabot ignores `@types/node` and TypeScript majors. Init notes TypeScript 6.0.x, `vite-env.d.ts`, `allowBuilds` and `packageManagerDependencies`.
- Node 26 (LTS since 2026-10-28) in every workflow and in `CONTRIBUTING.md`, which projects apply by hand. Projects on `ts` move `@types/node` to 26 at the same time (`docs/recipes.md`, "Moving to a new Node major").
- Pins refreshed: `github/codeql-action` v4.39.5, `EmbarkStudios/cargo-deny-action` v2.1.5, wrangler 4.170.0. Releases younger than a day stay out until the next update (`actions/setup-node` v7.2.0, `astral-sh/setup-uv` v10.4.1).
- Variable examples in `module.json` use neutral names (`my-app`).

### Fixed

- `bin/dev-kit.mjs` did nothing on Node 22.0–22.17 and 24.0–24.1, where `import.meta.main` doesn't exist; it now compares real paths, so it also runs when called through a symlink.
- `check --diff` labels the template side `b/dev-kit/<path>` instead of `bdev-kit/<path>`.

## [0.2.0] - 2026-11-05

### Added

- `project` in `.dev-kit.json`: extra permissions and third-party actions, merged into `.claude/settings.json` and `docs/github-settings.md`. Move a project's hand-added rules there so `check` stops reporting the file.
- `check` lists third-party actions in a project's workflows that aren't allowed.
- `ts`: optional `TS_DIR` for a package outside the repository root. Variables can declare a `pattern`, and `settings.json` fragments are rendered as templates.
- `TASKS.md` and `next-task`: a **Human Step** field; a task that has one stays open until the owner confirms it. Apply this to existing `TASKS.md` files by hand.
- `.gitignore` ignores `docs/private/`, and `AGENTS.md` has guardrails for private notes and new actions. Apply these to existing `AGENTS.md` and `.gitignore` files by hand.

### Changed

- `/dev-kit init` checks for a repository, commit identity and signing, and missing tools; reads existing documents for personal content; runs `git init` when needed; warns about CI failing until a language manifest exists; and lists the user steps in the order they must happen.
- Open Decisions in `TASKS.md` name the task they must be resolved before.
- Action pins refreshed to their newest releases.

## [0.1.0] - 2026-11-02

### Added

- `bin/dev-kit.mjs` with `list`, `init` (never overwrites, `--dry-run`, `--no-settings`) and `check` (`--diff`, `--all`).
- `core` module: AGENTS.md, SPEC.md and TASKS.md templates, the `next-task` skill with commit approval, merged `.claude/settings.json`, CI with gitleaks, CodeQL, Dependabot, rulesets, `docs/github-settings.md`, SECURITY, CONTRIBUTING, CHANGELOG, README, `.editorconfig`, `.gitignore`.
- `ts` module: strict `tsconfig.json`, `eslint.config.js`, `.npmrc` with `save-exact`, CI job, Dependabot for npm.
- `rust` module: CI job (fmt, clippy, test, cargo deny), `deny.toml`, Dependabot for Cargo.
- `cloudflare-pages` module, independent of the language: deploy of `DIST_DIR` with an optional `BUILD_COMMAND` (main's newest commit only, after CI), wrangler through `npx`, a `site` CI job when there is no `ts`, `scripts/check-live.mjs`, `docs/deploy.md`.
- Blocks on variables (`{{#VAR}}`), variables that may stay empty, and `init --modules` / `--remove` to change a project's modules later.
- The `dev-kit` user skill (`init`, `add`, `remove`, `update`, `status`). It decides every choice together with the user and writes nothing before the plan is approved. Also `global/CLAUDE.md`.
- `install.sh`: explains the kit, checks requirements, shows the plan per link and asks before changing anything; `--dry-run`, `--yes`, `--uninstall`; existing files are moved aside, never deleted; links from an earlier install (another copy, a moved kit) are updated in place; a rerun on an installed system changes nothing.
