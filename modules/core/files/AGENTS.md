# AGENTS.md - Engineering Constraints & Agent Context

<!-- Created from dev-kit {{DEV_KIT_VERSION}}. Agents may not edit this file (.claude/settings.json); change it yourself. -->

## System & Architecture Overview
- **Product:** {{NAME}} — {{DESCRIPTION}}
- **Stack:** <!-- TODO(dev-kit): runtimes, frameworks, hosting; versions that matter. -->
- **Primary Language Invariant:** All source code, interfaces, comments, commit messages and error messages are written in **English (en-US)**.

---

## Directory Layout & Domain Boundaries

```
.
<!-- TODO(dev-kit): the tree, with one line per directory saying what lives there and what may not. -->
```

---

## Deterministic CLI Commands

Always run these commands from the repository root:

{{#ts}}
- **Install Dependencies:** `pnpm install --frozen-lockfile`
- **Development:** `pnpm dev`
- **Type Check:** `pnpm run typecheck`
- **Linter:** `pnpm run lint`{{#PRETTIER}} (also `prettier --check .`; format with `pnpm run format`){{/PRETTIER}}
- **Tests:** `pnpm run test`
- **Production Build:** `pnpm run build`
{{/ts}}
{{#rust}}
- **Rust Format:** `cargo fmt --all --check`
- **Rust Lint:** `cargo clippy --workspace --all-targets -- -D warnings`
- **Rust Tests:** `cargo test --workspace`
- **Rust Dependency Policy:** `cargo deny check`
{{/rust}}
{{#python}}
- **Python Install:** `uv {{#PY_DIR}}--directory {{PY_DIR}} {{/PY_DIR}}sync --locked`
- **Python Lint:** `uv {{#PY_DIR}}--directory {{PY_DIR}} {{/PY_DIR}}run ruff check .` and `uv {{#PY_DIR}}--directory {{PY_DIR}} {{/PY_DIR}}run ruff format --check .`
- **Python Type Check:** `uv {{#PY_DIR}}--directory {{PY_DIR}} {{/PY_DIR}}run mypy .`
- **Python Tests:** `uv {{#PY_DIR}}--directory {{PY_DIR}} {{/PY_DIR}}run pytest`
- **Python Audit:** `uv {{#PY_DIR}}--directory {{PY_DIR}} {{/PY_DIR}}run pip-audit`
{{/python}}
{{#tauri}}
- **Desktop Dev:** `pnpm --dir {{#TAURI_DIR}}{{TAURI_DIR}}{{/TAURI_DIR}}{{^TAURI_DIR}}.{{/TAURI_DIR}} exec tauri dev`
- **Desktop Build:** `pnpm --dir {{#TAURI_DIR}}{{TAURI_DIR}}{{/TAURI_DIR}}{{^TAURI_DIR}}.{{/TAURI_DIR}} exec tauri build --bundles appimage` (releases come from `.github/workflows/release.yml`; `docs/recipes.md`, "Desktop releases")
{{/tauri}}
{{#compose}}
- **Compose Check:** `docker compose --env-file .env.example config --quiet` (CI also rejects ports beyond `127.0.0.1` and `env_file`)
- **Compose Build:** `docker compose build --pull`
- **Compose Run:** `docker compose up --build --wait`, stopped with `docker compose down` (never `-v`: it deletes the volumes and their data)
{{/compose}}
{{^ts}}
{{^rust}}
{{^python}}
<!-- TODO(dev-kit): install, dev, lint, test and build commands. -->
{{/python}}
{{/rust}}
{{/ts}}

---

## Architectural Invariants & Data Rules

<!-- TODO(dev-kit): the rules the code must never break, numbered, each concrete enough to test.
     SPEC.md holds the behaviour; this section holds what must stay true while it changes. -->

1. ...

---

## Hard Guardrails (Agent Prohibitions)

{{#ts}}
- **DO NOT** use TypeScript `any`. Use precise types, or `unknown` with type guards.
- **DO NOT** install dependencies with `pnpm add` (denied in `.claude/settings.json`). Write them into `package.json` by hand at an exact version published at least a day ago (`npm view <pkg> time`; CI rejects newer ones), then run `pnpm install`.
{{/ts}}
{{#python}}
- **DO NOT** install packages with `uv add` or `pip install` (denied). Write them into `pyproject.toml` by hand at an exact version published at least a day ago (`exclude-newer` rejects newer ones), then run `uv lock` and `uv sync`.
{{/python}}
{{#rust}}
- **DO NOT** install crates with `cargo add` (denied). Write them into `Cargo.toml` by hand at a current version (`cargo search <crate>`), under a license `deny.toml` allows.
{{/rust}}
{{#compose}}
- **DO NOT** publish a Compose port beyond `127.0.0.1` or use `env_file` (CI fails on both). Pass a service only the variables it reads under `environment:`, and add each new one to `.env.example` with a placeholder.
- **DO NOT** pin an image by tag alone, in the Compose file or a Dockerfile. Use the exact tag plus the index digest (`docs/recipes.md`, "Docker images").
{{/compose}}
- **DO NOT** pin a GitHub Action by tag. Pin it to a full commit SHA with the tag in a comment; Dependabot keeps the pins current.
- **DO NOT** add a third-party GitHub Action without telling the owner. GitHub blocks it until the owner lists it under `project.actions` in `.dev-kit.json` and applies `docs/github-settings.md`.
- **DO NOT** commit secrets, tokens or `.env` files. gitleaks runs on every push.
- **DO NOT** load the whole `.env` in tests, fixtures or migrations. Read only the variable that piece needs, so real keys never reach the test process. CI has no `.env`, so such a leak passes there and only shows on machines that hold keys.
- **DO NOT** commit or link to `docs/private/`. It holds personal notes and stays git-ignored.
- **DO NOT** invent facts in content, docs or metadata (names, dates, numbers, links). Ask instead.
- **DO NOT** weaken a check to make it pass (skipped tests, `eslint-disable`, lowered CI thresholds) without saying so in the report.
<!-- TODO(dev-kit): project-specific prohibitions. -->

---

## Testing Conventions

- Test inputs that are files of the project's own languages (some invalid on purpose) live in `tests/fixtures/`. Linters and type checkers skip that folder; tests read the files as data.
- A test that covers every member of a shared list (formats, locales, roles) loops over the exported constant, not a hand-written copy, so a new member is tested automatically.
- An expected value changed on purpose (a count, a snapshot) is named in the task report with its reason.

---

## Known Pitfalls

<!-- Things that cost time once, so they don't cost it again. The next-task skill reads this list
     before every task. Add an entry whenever a task hits a non-obvious problem. -->

- None yet.

---

## Agent Task Execution Protocol

Tasks come from `TASKS.md`, one at a time (the `next-task` skill runs this loop):

1. **Context Discovery:** Read the task's Read-Only Context Files and the SPEC.md sections it points to.
2. **Plan & Boundary Check:** List the files you'll touch; stay inside the task's Target Files; check the invariants above.
3. **Implementation:** Clean, minimal code. No dead code, no premature abstractions. Tests for the rules the task names.
4. **Verification:** Run the task's Verification commands, then the repo-wide checks above. Zero errors, zero new warnings.
5. **Report & Commit:** Mark the task completed in TASKS.md, report, propose a conventional commit message and wait for approval before committing. The task's branch then goes to `main` through a pull request that the owner squash-merges once CI passes.
