# TASKS.md - dev-kit 0.3.0 Implementation Plan

<!-- The kit's own plan, in the format of modules/core/files/TASKS.md. One task per session; after
     a task is verified, its commit is proposed and made only after the owner approves. Status lines
     are the only completion marker: `⏳ Pending` or `✅ Completed (YYYY-MM-DD)`. Items describe the
     kit only: no names or details of the projects the lessons came from. -->

## Plan Architecture & Prerequisites
- **Goal:** Release 0.3.0 with the lessons collected since 0.2.0: quieter `check`, a stronger
  `next-task` skill, recipes for Git, CI and Dependabot, better templates and init steps, fixes in
  the `ts` and `cloudflare-pages` modules, and a new `python` module.
- **Execution Strategy:** `check` first (it decides what later template changes cost projects),
  then the skills, then templates and init, then the modules, then the release.
- **Prerequisites:** Node 24, Docker (actionlint), `gh` authenticated for pin lookups.
- **Rules for every task:**
  - Each user-visible change gets a line under `## [Unreleased]` in `CHANGELOG.md`; changes a
    project must apply by hand (owned files such as `AGENTS.md`) say so.
  - Exact versions, looked up at task time; a new dependency version must be at least a day old.
  - Edits the session may not make (files under `.claude/skills/`, agent instructions) go to the
    owner as one direct command with a 1–2 sentence explanation, tested on a copy first.
- **Common verification** (every task, plus the task's own checks):
```bash
node --test
bash -n install.sh
out=$(mktemp -d) && node scripts/render-all.mjs "$out" >/dev/null
for dir in "$out"/*/; do docker run --rm -v "$dir:/repo" -w /repo docker.io/rhysd/actionlint:1.7.12 -color=false || echo "FAIL $dir"; done
```

---

## Open Decisions (resolve before the task named in each item)
1. **How `check` treats action pin bumps (before Task 1):** ✅ Resolved 2026-12-02: a file that
   differs only in action pins counts as current; the summary counts such files and `--all` lists
   them. Comparing against the newest pin would need the network and would report every pin
   Dependabot has not bumped yet. `update` never replaces a newer project pin with the kit's.
2. **Where the recipes live (before Task 4):** ✅ Resolved 2026-12-02: a kit-managed
   `docs/recipes.md` that `next-task` points to, so the skill stays short and recipes are read
   only when needed.
3. **Docker image builds in CI (before Task 7):** ✅ Resolved 2026-12-02: a core variable,
   `DOCKER_DIRS`, adds a `docker build` job, so a Dependabot `docker` PR is tested by CI rather
   than by a note someone may forget.
4. **Prettier in `ts` (before Task 8):** ✅ Resolved 2026-12-02: a variable, `PRETTIER`, so every
   project gets the same tested setup and the ignore list follows the kit's files by itself.
5. **Pages Functions (before Task 9):** ✅ Resolved 2026-12-02: a variable. It became `FUNCTIONS`
   (`true` or empty) rather than `FUNCTIONS_DIR`, because `wrangler pages deploy` has no option for
   the Functions directory and always reads `functions/` from where it runs.
6. **Python module shape (before Task 10):** ✅ Resolved 2026-12-02: `PY_DIR` like `TS_DIR`;
   pydantic's mypy plugin with `PYDANTIC`; versions at least a day old at the time (uv 0.13.10,
   setup-uv v10.4.0, ruff 0.17.6, mypy 2.4.1, pytest 9.2.0, pip-audit 2.10.1).

---

## Ordered Task Breakdown

### Task 1: Quiet `check` after setup and Dependabot merges
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code
- **Human Step:** None
- **Read-Only Context Files:** `README.md`, `CHANGELOG.md`
- **Target Files (Create/Modify):**
  - `bin/dev-kit.mjs`
  - `modules/core/module.json`
  - `tests/dev-kit.test.mjs`
  - `CHANGELOG.md`, `README.md`
- **Step-by-Step Instructions:**
  1. Add `docs/github-settings.md` to `owned` in `modules/core/module.json`: its "Applied" table
     is filled in by each project, so `check` reports it as differing forever. Say in the
     CHANGELOG that template changes to it are now visible only with `check --all`.
  2. Make `check` treat a file that differs from the template only in action pins (`uses:` SHA
     and tag comment) as current, per Open Decision 1.
  3. Tests: a filled-in `github-settings.md` is not reported; a workflow with a bumped pin is not
     reported; a real change in the same workflow still is.
- **Verification:** common verification.

---

### Task 2: `next-task` working rules
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Docs
- **Human Step:** Run the command for `SKILL.md` if the edit is blocked in the session.
- **Read-Only Context Files:** `modules/core/files/TASKS.md`, `modules/core/files/AGENTS.md`
- **Target Files (Create/Modify):**
  - `modules/core/files/.claude/skills/next-task/SKILL.md`
  - `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. Read the code before stating in a report how existing code behaves; before predicting how
     a released or deployed artifact behaves, check it was built from a commit that has the change.
  2. Claims that something does not exist or is not supported: search everything that ships text
     (README, docs, tests, source) with spelling variants (hyphens, plurals, `auto.?reload` style).
  3. Probe the real system (library, database, API) with a small query before designing around
     how it behaves; after the tests, suggest one cheap run on real data and name its cost.
  4. Never touch the status line before every check has passed.
  5. Decisions that come up inside a task: ask, then record each as a resolved Open Decision with
     its reason (the invariant it protects), and update `SPEC.md` when behaviour changes.
  6. A task's Human Step or steps may change when the owner explicitly approves it in the
     conversation; the report names the change.
  7. The report lists every test expectation that changed on purpose, with the reason, so it
     cannot be mistaken for a weakened check.
  8. Before a `!` command (setting, pitfall, owner-edited file), say in 1–2 sentences what it does.
  9. Scratch work goes into a fresh temp directory (`rm -rf` is denied); single files from GitHub
     via `gh api`.
  10. Decisions that depend on prices or quotas cite the provider's current pricing and limit
      pages, fetched at decision time.
  11. Tests that cover a shared constant loop over the exported constant, not a hand-written copy.
- **Verification:** common verification; read the rendered `SKILL.md` once start to end.

---

### Task 3: Owner-edited files and independent agent review
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Docs
- **Human Step:** Run the command for `SKILL.md` if the edit is blocked in the session.
- **Read-Only Context Files:** `modules/core/files/.claude/skills/next-task/SKILL.md`
- **Target Files (Create/Modify):**
  - `modules/core/files/.claude/skills/next-task/SKILL.md`
  - `modules/core/files/AGENTS.md` (if a pointer is needed)
  - `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. Owner-edited and blocked files (`AGENTS.md`, `SPEC.md`, `.claude/skills/**`): explain the
     change in 1–2 sentences, test the command on a copy in the temp directory and show the diff,
     then give one direct command (sed, perl or heredoc) that makes the change; no script files.
     Fold the owner's edit into the same commit as the code it describes.
  2. Independent agent review for data and content the owner cannot check by hand (datasets,
     docs, fixtures): two fresh reviewer agents per round with identical, versioned instructions
     kept in the repository; the main agent verifies every finding in the code; the owner decides
     only conflicts and unconfirmed findings; repeat after any major finding; stop after two
     consecutive minor-only rounds, at most four. Record every round; never write that the owner
     verified items they did not.
- **Verification:** common verification.

---

### Task 4: Git, CI and Dependabot recipes
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Docs
- **Human Step:** Run the command for `SKILL.md` if the edit is blocked in the session.
- **Read-Only Context Files:** `modules/core/files/.github/workflows/ci.yml`, `modules/core/files/.github/workflows/codeql.yml`
- **Target Files (Create/Modify):**
  - `modules/core/files/docs/recipes.md` (per Open Decision 2) and `modules/core/files/.claude/skills/next-task/SKILL.md`
  - `CHANGELOG.md`, `README.md`
- **Step-by-Step Instructions:**
  1. Watching CI after a push: `gh run list --commit` with a short SHA returns nothing; filter
     `gh run list --json databaseId,headSha,workflowName` on the full SHA, wait until runs appear,
     `gh run watch --exit-status` each. Watch the newest commit; a run superseded by
     `cancel-in-progress` shows `cancelled` and is expected. Cover CI and CodeQL (separate workflows).
  2. Dependabot: PRs touching the same lockfile conflict after the first merge (merge one, comment
     `@dependabot rebase` on the rest, wait for green). When an advisory turns every PR red: one PR
     that bundles the stuck updates and fixes the advisory with exact-pinned overrides; Dependabot
     closes the superseded PRs. PRs opened on a failing first commit need `@dependabot rebase`.
  3. Never force-push: after a base merged, push the rebased commits under a new branch name and
     open a new PR. Name this path where the skill forbids force-push.
  4. Release per branch: one `feat/<version>` branch with a draft PR holding a checklist per task;
     the release commit (dated CHANGELOG, version files) on the same branch; the merge command for
     the owner with explicit `--subject "... (#N)"` and `--body`; wait for CI and CodeQL on `main`
     before the owner tags.
  5. Branch cleanup after squash merges: `git fetch --prune`, branches whose upstream is `[gone]`,
     compare each tip with the PR's `headRefOid`, `git branch -D` only the matching ones;
     `git worktree list`, and `unlock` + `prune` a worktree whose lock names a dead process.
  6. Moving to a new Node major: `node-version` in every workflow, `@types/node` at the same major
     (lift a Dependabot ignore with `@dependabot unignore`), `engines`; Node 25+ webstorage warning
     (`--no-experimental-webstorage` in `vitest.config.ts`); distribution Node packages that ship
     small-ICU break locale tests until the full-ICU package is installed.
- **Verification:** common verification; every `gh` command in the recipes run once read-only
  against the kit's own repository.

---

### Task 5: Core templates
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Docs
- **Human Step:** None
- **Read-Only Context Files:** `CHANGELOG.md`
- **Target Files (Create/Modify):**
  - `modules/core/files/AGENTS.md`, `README.md`, `TASKS.md`, `docs/github-settings.md`
  - `skills/dev-kit/SKILL.md` (init plan step)
  - `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. `AGENTS.md`: secrets in `.env` never reach tests (read only the variable a test needs, never
     load the whole file); test inputs that are source files live in `tests/fixtures/`, which
     linters skip; testing guidance on looping over shared constants.
  2. `README.md`: "What works today" and "What comes next"; results, numbers and demo links appear
     only once they exist; HTTPS clone URL.
  3. `TASKS.md`: per feature task, the entry points that must use the feature, so a capability is
     not built and never reached; the same question in the init plan step.
  4. `docs/github-settings.md`: with no bypass actors, a wrong `v*` tag can only be deleted after
     disabling the ruleset.
- **Verification:** common verification.

---

### Task 6: Init skill and GitHub settings
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code + Docs
- **Human Step:** None
- **Read-Only Context Files:** `modules/core/files/docs/github-settings.md`
- **Target Files (Create/Modify):**
  - `skills/dev-kit/SKILL.md`
  - `modules/core/files/scripts/apply-github-settings.sh` (new), `modules/core/module.json`
  - `modules/core/files/docs/github-settings.md`
  - `tests/dev-kit.test.mjs`, `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. First-push warning: Dependabot fails too until the language manifest exists
     (`dependency_file_not_found`); check whether Cargo behaves the same before writing it for `rust`.
  2. `scripts/apply-github-settings.sh`: applies the settings of `docs/github-settings.md` in one
     run (variables don't survive between `!` commands), then read-only `gh api` checks; the init
     report gives a filled `gh repo create ... --description ... --homepage ...` line.
  3. Going public: a pre-flight (gitleaks over the full history, author emails, mentions of other
     projects in history), then in order: visibility, rulesets, secret scanning + push protection,
     private vulnerability reporting, fork-PR approval for all external contributors.
  4. Adding a dependency: pick a version at least a day old (`npm view <pkg> time`), since CI's
     release-age check rejects what a cached local install accepts.
- **Verification:** common verification; `bash -n` and `shellcheck` (if installed) on the new
  script; a `--dry-run` style run against a test repository is not done (it changes GitHub state).

---

### Task 7: Docker-related rules in core
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code + Docs
- **Human Step:** None
- **Read-Only Context Files:** `modules/core/dependabot.yml`
- **Target Files (Create/Modify):**
  - `skills/dev-kit/SKILL.md`, `docs/recipes.md` template
  - `modules/core/files/.github/workflows/ci.yml` (per Open Decision 3)
  - `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. Dependabot `docker` entries get `ignore` rules from day one: semver-major per base image, and
     semver-minor where the minor is the release line (Python, nginx stable); a `docker-compose`
     entry when Compose pins images by digest.
  2. Version inputs Dependabot never touches (`node-version`, a setup action's `version:`) get a
     "keep in step with ..." comment naming the file they follow.
  3. Images pinned by digest use the multi-arch index digest (`docker buildx imagetools inspect`,
     top line), not a platform manifest.
  4. Docker images in CI per Open Decision 3.
- **Verification:** common verification.

---

### Task 8: `ts` module
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code + Docs
- **Human Step:** None
- **Read-Only Context Files:** `modules/ts/module.json`
- **Target Files (Create/Modify):**
  - `modules/ts/settings.json`, `modules/ts/files/eslint.config.js`, `modules/ts/files/.npmrc`, `modules/ts/module.json`
  - `skills/dev-kit/SKILL.md`, `tests/dev-kit.test.mjs`, `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. pnpm: a lockfile from a global pnpm switching to a pinned one lacks
     `packageManagerDependencies` and CI's frozen install fails; the skill checks for that section.
     `minimumReleaseAgeStrict: true`, so too-new packages are not silently excluded.
     `Edit(pnpm-workspace.yaml)` also at the root (needed for `allowBuilds`, e.g. esbuild, workerd).
  2. TypeScript 6.0.x until typescript-eslint supports 7; with Vite, `src/vite-env.d.ts`
     (`noUncheckedSideEffectImports` is on by default).
  3. Permissions: `Edit(*.html)` at the package root.
  4. ESLint `ignores`: `.venv/`, `.wrangler/`, `tests/fixtures/`.
  5. Dependabot: ignore semver-major updates of `@types/node`, so the types follow the Node major
     in the workflows (the recipe "Moving to a new Node major" lifts it).
  6. Prettier per Open Decision 4, with a `.prettierignore` for kit-managed files.
- **Verification:** common verification; a rendered `ts` project's `eslint.config.js` parses.

---

### Task 9: `cloudflare-pages` module
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code + Docs
- **Human Step:** None
- **Read-Only Context Files:** `modules/cloudflare-pages/module.json`
- **Target Files (Create/Modify):**
  - `modules/cloudflare-pages/files/docs/deploy.md`, `files/scripts/check-live.mjs`, `module.json`
  - new: `files/public/_headers`, a 404 page, Functions files (per Open Decision 5)
  - `modules/core/files/.gitignore`, `tests/dev-kit.test.mjs`, `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. `.wrangler/` in `.gitignore` (and ESLint, Task 8).
  2. Functions per Open Decision 5: permission, `tsconfig` with `@cloudflare/workers-types`,
     `tsc -p functions` only once a function exists.
  3. Ship `_headers` and a 404 page. `deploy.md` pitfalls: without a top-level `404.html` every
     unknown path returns `index.html` with 200; with only `onRequestGet`, `HEAD` falls through to
     the static page; `_headers` does not apply to Function responses; Vite multi-page input is
     `build.rolldownOptions.input`; `wrangler pages dev` keeps its edge cache across restarts.
  4. `check-live.mjs` also checks the CSP and HSTS headers when `_headers` exists.
  5. `deploy.md`: `*.pages.dev` may be unreachable from the dev machine (ask for a browser check);
     the current API-token click-path, a one-year expiry, account-owned tokens as an alternative,
     and the expiry recorded in the "Applied" table.
- **Verification:** common verification; `node --check` on the scripts.

---

### Task 10: `python` module
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code + Docs
- **Human Step:** None
- **Read-Only Context Files:** `modules/ts/*` (as the pattern), `bin/dev-kit.mjs`
- **Target Files (Create/Modify):**
  - new `modules/python/` (`module.json`, `settings.json`, `dependabot.yml`, files)
  - `modules/core/files/.github/workflows/ci.yml`, `modules/core/files/.gitignore`
  - `skills/dev-kit/SKILL.md`, `tests/dev-kit.test.mjs`, `README.md`, `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. `uv` project with `package = false`, exact pins, `exclude-newer = "1 day"` in `[tool.uv]`;
     ruff, mypy strict (pydantic plugin per Open Decision 6), pytest, pip-audit.
  2. CI job with `astral-sh/setup-uv` (its `version:` with a keep-in-step comment), Dependabot `uv`
     entry, `python` in the CodeQL languages, Python caches in `.gitignore`.
  3. Rules: tests never load the whole `.env`; `tests/fixtures/` in ruff `extend-exclude`; a sibling
     directory (e.g. evals) gets its own tool config, is in `testpaths`, and is covered by the CI
     ruff and mypy steps (pytest reads config from the paths it is given).
  4. Framework pitfalls found so far go into the skill as notes to verify, not as module files.
- **Verification:** common verification (render-all now includes `python` combinations); a
  rendered `python` project's `pyproject.toml` passes `uv lock` in a temp directory.

---

### Task 11: Browser check recipe
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Docs
- **Human Step:** None
- **Read-Only Context Files:** `docs/recipes.md` template
- **Target Files (Create/Modify):**
  - `docs/recipes.md` template, `modules/core/files/.claude/skills/next-task/SKILL.md` (pointer)
  - `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. For tasks with UI: `playwright-core` installed in the job's temp directory (never in the
     project) driving a cached Chromium against the local dev server; screenshots per state,
     theme and width; keyboard checks; CSP-violation listening; "no page errors, no horizontal
     scroll" as standard report lines.
- **Verification:** common verification.

---

### Task 12: Release 0.3.0
- **Status:** ⏳ Pending
- **Type:** Release
- **Human Step:** After the push, run `/dev-kit update` in projects when convenient.
- **Read-Only Context Files:** `scripts/refresh-pins.mjs`
- **Target Files (Create/Modify):**
  - `CHANGELOG.md`, `VERSION`, `README.md`, pinned actions and tools (wrangler included)
- **Step-by-Step Instructions:**
  1. Refresh pins with `scripts/refresh-pins.mjs`; update wrangler to a version at least a day old.
     Move `node-version` in the templates and the kit's own CI from 24 to 26 (the current LTS;
     confirm on the Node release schedule), following the Node-major checklist from Task 4.
  2. Date `[Unreleased]` as `[0.3.0]`, bump `VERSION`, check README's module list.
  3. Mark this plan's tasks complete; remove or archive this file after the release.
- **Verification:** common verification; `git grep` for names of other projects returns nothing.

---

## Deferred
- Docker/Compose module (a `docker-compose` Dependabot entry for Compose files that pin images,
  allowlist `.dockerignore` shipped as a file, image tag plus digest, non-root user,
  healthchecks with `service_healthy`, `cap_drop`, `no-new-privileges`, ports on `127.0.0.1`,
  only the env vars a service reads): when a project needs it.
- Desktop module (AppImage update information, `.zsync` verification in the release job): when a
  project needs it.

---

## Dependency Graph & Critical Path

```text
Task 1 (check) ──► Task 2 (rules) ──► Task 3 (owner files) ──► Task 4 (recipes)
                                                                   │
Task 5 (templates) ──► Task 6 (init) ──► Task 7 (docker) ◄─────────┘
                                             │
                          Task 8 (ts) ──► Task 9 (pages) ──► Task 10 (python) ──► Task 11 ──► Task 12
```
