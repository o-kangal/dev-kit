# TASKS.md - dev-kit 0.4.0 Implementation Plan

<!-- The kit's own plan, in the format of modules/core/files/TASKS.md. One task per session; after
     a task is verified, its commit is proposed and made only after the owner approves. Status lines
     are the only completion marker: `⏳ Pending` or `✅ Completed (YYYY-MM-DD)`. Items describe the
     kit only: no names or details of the projects the lessons came from. -->

## Plan Architecture & Prerequisites
- **Goal:** Release 0.4.0 with the modules deferred from 0.3.0 (`compose` and a Linux-only `tauri`
  release module) and an installer that works when started from a file manager.
- **Execution Strategy:** the installer first (small, independent), then `compose` (it also covers
  Dockerfiles built from a parent context, which `DOCKER_DIRS` can't), then `tauri`, then the
  release. Both modules start from what real projects needed and grow with the next ones; nothing
  is written for platforms or setups the kit has no experience with (macOS, Windows).
- **Prerequisites:** Node 26, Docker (actionlint, compose checks), `gh` authenticated for pin
  lookups.
- **Rules for every task:**
  - Each user-visible change gets a line under `## [Unreleased]` in `CHANGELOG.md`; changes a
    project must apply by hand (owned files such as `AGENTS.md`) say so.
  - Exact versions, looked up at task time; a new dependency or action version must be at least a
    day old.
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
1. **Desktop module scope (before Task 3):** ✅ Resolved 2026-12-02: Linux only (AppImage, deb,
   rpm), the one setup the kit has real experience with. macOS and Windows come when a project
   brings that experience, not before.
2. **Compose checks in CI (before Task 2):** ✅ Resolved 2026-12-02: `docker compose config` and
   `docker compose build --pull`, no `up --wait` smoke test: it needs no `.env`, stays fast, and
   still proves every image builds from the context Compose gives it.
3. **Module names and variables (before Task 2 and Task 3):** ✅ Resolved 2026-12-02 for Task 2:
   `compose`, with `COMPOSE_FILE` (default `compose.yaml`) for the Compose file at the repository
   root, where `docker compose` and Dependabot look for it. Resolved 2026-12-02 for Task 3: `tauri`,
   with `TAURI_DIR` and `TAURI_UPDATER`; a tag must match the versions in `tauri.conf.json`,
   `Cargo.toml` and `package.json` and have a dated CHANGELOG section, which gives the notes.
4. **Relation of `compose` to `DOCKER_DIRS` (before Task 2):** ✅ Resolved 2026-12-02: one `docker`
   CI job. With `compose` it builds through Compose (any build context, never an image twice);
   without it, per directory as before. `DOCKER_DIRS` lists the directories holding a Dockerfile,
   because Dependabot's `docker-compose` entry updates only the file's `image:` lines, not the
   Dockerfiles' `FROM` lines. The job also fails on a port published beyond `127.0.0.1` and on
   `env_file`, so the two rules that keep services private and secrets scoped are checked, not
   only written down.

---

## Ordered Task Breakdown

### Task 1: Installer started from a file manager
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code
- **Human Step:** Start `install.sh` once with right-click → "Run as a Program" in the file manager
  and confirm a terminal opens, asks, and stays open at the end.
- **Read-Only Context Files:** `README.md`
- **Target Files (Create/Modify):**
  - `install.sh`, `tests/install.test.mjs`, `README.md`, `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. With no terminal on stdin, no `--yes` and a graphical session (`WAYLAND_DISPLAY` or
     `DISPLAY`), relaunch the script with its arguments in the first terminal emulator found:
     `ptyxis`, `kgx`, `gnome-terminal`, `konsole`, `xfce4-terminal`, `xterm` (each with its own
     "run this command" syntax). Mark the relaunch (an environment variable) so it never loops.
  2. In the relaunched window, wait for Enter before closing, on success and on failure.
  3. If no terminal emulator is found, tell the user with `notify-send` when it exists; keep the
     current message and exit code otherwise.
  4. Tests: no graphical session → unchanged behaviour; a fake terminal emulator on `PATH` is
     called with the script and its arguments; the relaunch marker prevents a second relaunch;
     no emulator → `notify-send` (also faked) is called.
- **Verification:** common verification; the Human Step.
- **Outcome:** the Human Step showed that GNOME Files already runs the script in a Ptyxis window
  of its own, which closed the moment the installer ended. Added: when the script is its terminal
  session's leader (no shell in between), it waits for Enter. The relaunch stays for file managers
  that start it without a terminal, and is skipped under CI or Claude Code and when stdout is a
  pipe or a file. Confirmed by the owner from GNOME Files.

---

### Task 2: `compose` module
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code + Docs
- **Human Step:** None
- **Read-Only Context Files:** `modules/python/*` (as the pattern), `bin/dev-kit.mjs`,
  `modules/core/files/docs/recipes.md` ("Docker images")
- **Target Files (Create/Modify):**
  - new `modules/compose/` (`module.json`, `settings.json`, `dependabot.yml`, files)
  - `modules/core/files/.github/workflows/ci.yml`, `modules/core/files/AGENTS.md`,
    `modules/core/files/docs/recipes.md`
  - `skills/dev-kit/SKILL.md`, `scripts/render-all.mjs`, `tests/dev-kit.test.mjs`, `README.md`,
    `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. Resolve Open Decisions 3 and 4 with the owner.
  2. CI job: `docker compose -f <file> config --quiet` and `docker compose build --pull`, with
     every variable the file requires taken from `.env.example` (never a real `.env`).
  3. Dependabot `docker-compose` entry for images pinned in the Compose file, with the same
     major/minor ignore rules as the `docker` entry.
  4. A project-owned `.dockerignore` seed as an allowlist (`*`, then `!` entries; caches and
     `node_modules` excluded again), and a project-owned `.env.example` seed.
  5. Conventions in `docs/recipes.md` or a new `docs/compose.md` (decide in the task): images as
     exact tag plus index digest, non-root user, healthchecks with
     `depends_on: condition: service_healthy`, `cap_drop: [ALL]`,
     `security_opt: [no-new-privileges:true]`, ports bound to `127.0.0.1`, required variables with
     `${VAR:?message}`, and only the variables a service reads under `environment:` instead of
     `env_file`.
  6. Permissions: `Bash(docker compose *)`, `Edit(<compose file>)`, `Edit(.env.example)`,
     `Edit(.dockerignore)`; `.env` stays denied.
- **Verification:** common verification (render-all includes `compose` combinations); in a temp
  directory, a rendered project with a small Compose file and Dockerfile passes the CI job's
  commands locally.

---

### Task 3: `tauri` module (Linux releases)
- **Status:** ✅ Completed (2026-12-02)
- **Type:** Code + Docs
- **Human Step:** None
- **Read-Only Context Files:** `modules/ts/*`, `modules/rust/*`, `bin/dev-kit.mjs`,
  `modules/core/files/docs/recipes.md` ("Releases on a branch")
- **Target Files (Create/Modify):**
  - new `modules/tauri/` (`module.json`, `settings.json`, files)
  - `skills/dev-kit/SKILL.md`, `scripts/render-all.mjs`, `tests/dev-kit.test.mjs`, `README.md`,
    `CHANGELOG.md`
- **Step-by-Step Instructions:**
  1. A `release.yml`: a `v*` tag builds AppImage, deb and rpm on the oldest supported Ubuntu
     runner and drafts a GitHub Release; started by hand it is a dry run that keeps the files as a
     workflow artifact. A tag must match the version in `tauri.conf.json`.
  2. AppImage update information for AppImage managers: `LDAI_VERSION` and
     `LDAI_UPDATE_INFORMATION` (`gh-releases-zsync|<owner>|<repo>|latest|<pattern>.zsync`). The
     job checks the `.upd_info` section, the extracted `.desktop` file's `X-AppImage-Version`, and
     the `.zsync` (found where the bundler ran, its SHA-1 equal to the AppImage's) before
     publishing it.
  3. `SHA256SUMS`, checked again in the publish job; build provenance attestation only when the
     repository is public; least-privilege `permissions` per job.
  4. With `TAURI_UPDATER`: `createUpdaterArtifacts` and the signing key from secrets, only in the
     release job.
  5. System libraries for the build in a project-owned list file; the module needs `rust` and
     `ts` (say so in `module.json` and `init`).
  6. Notes for `init` and the docs: the first release that carries update information can't be
     updated through a manager from the release before it; the real end-to-end test is the next
     release.
- **Verification:** common verification (render-all includes `tauri`); actionlint passes on the
  rendered `release.yml`.

---

### Task 4: Release 0.4.0
- **Status:** ⏳ Pending
- **Type:** Release
- **Human Step:** After the push, run `/dev-kit update` in projects when convenient.
- **Read-Only Context Files:** `scripts/refresh-pins.mjs`
- **Target Files (Create/Modify):**
  - `CHANGELOG.md`, `VERSION`, `README.md`, pinned actions and tools
- **Step-by-Step Instructions:**
  1. Refresh pins with `scripts/refresh-pins.mjs`, including the ones held back in 0.3.0 for being
     younger than a day.
  2. Date `[Unreleased]` as `[0.4.0]`, bump `VERSION`, check README's module list and the
     installer's "What this kit is" text.
  3. Mark this plan's tasks complete; remove this file in the release commit.
- **Verification:** common verification; `git grep` for names of other projects returns nothing.

---

## Dependency Graph & Critical Path

```text
Task 1 (installer)
Task 2 (compose) ──► Task 3 (tauri) ──► Task 4 (release)
```
