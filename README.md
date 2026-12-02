# dev-kit

A development system for [Claude Code](https://claude.com/claude-code) projects, packaged so a new project starts with it on day one: an agent-ready plan (`AGENTS.md`, `SPEC.md`, `TASKS.md` and a `next-task` skill), tight Claude permissions, CI with secret scanning and CodeQL, Dependabot, branch rulesets, security docs, and optional modules for TypeScript, Rust, Python, Docker Compose, Cloudflare Pages and Tauri desktop releases.

It has two halves:

- **Templates and a renderer** (`modules/`, `bin/dev-kit.mjs`): plain files, one directory per module, rendered with a dependency-free Node script. It never overwrites a file, and it can tell a project which of its kit files have fallen behind.
- **A Claude Code skill** (`skills/dev-kit`): runs the renderer and does the parts that need judgement, such as choosing modules, filling in the project-specific sections from the code and the conversation, and merging kit updates into files the project has changed. It makes every choice together with you. It says what it found, explains the options and recommends one, and writes nothing until you have approved the plan.

## Install

```bash
git clone https://github.com/o-kangal/dev-kit.git ~/Coding/dev-kit
~/Coding/dev-kit/install.sh --dry-run   # see what it would do
~/Coding/dev-kit/install.sh             # explains, checks requirements, shows the plan, asks
```

The installer creates two symbolic links and nothing else. Nothing is copied, downloaded or run as root:

- `~/.claude/skills/dev-kit` → `skills/dev-kit`, the `/dev-kit` skill;
- `~/.claude/CLAUDE.md` → `global/CLAUDE.md`, preferences that hold in every project.

It first says what the kit is and checks the requirements (Node 22+ and git; gh and Docker are optional). Then it shows, for each link, whether it will be created, is already there, or replaces a file. A file of yours that is in the way is moved to `<name>.bak-<timestamp>`, never deleted. A link from an earlier install, into another copy of the kit or into a kit that has moved, is just pointed here again. Running it again on an installed system changes nothing. Nothing changes until you answer `y`. Without a terminal to answer in (CI, scripts), it stops unless you pass `--yes`. You can also start it from a file manager ("Run as a Program"): when the file manager opens a terminal for it, as GNOME Files does, the window stays open until you press Enter; when it doesn't, the installer reopens itself in the first terminal emulator it finds (Ptyxis, GNOME Console, GNOME Terminal, Konsole, Xfce Terminal or xterm), and with none of them installed a desktop notification says to run it from a terminal.

`git pull` in the kit updates both links. `./install.sh --uninstall` removes them after asking, and only if they point into this kit.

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
- **Runtime modules** (`compose`) run the project's services together: CI validates the Docker Compose file, keeps ports on `127.0.0.1` and secrets scoped per service, and builds every image.
- **Release modules** (`tauri`) package and release an app: `tauri` builds a Tauri desktop app's Linux packages from a version tag, and brings `rust` and `ts` with it.
- **Frameworks** (React, Astro, …) are not modules. The framework's own scaffolder sets them up, and their rules go into project skills.

So a plain HTML site is `cloudflare-pages` alone, an Astro site is `ts` + `cloudflare-pages`, and a Rust/WASM site is `rust` + `cloudflare-pages`.

A module is added when a real project needs it, built from what that project needed. Templates nobody uses go stale without anyone noticing.

| Module | Adds |
|---|---|
| `core` (always) | `AGENTS.md`, `SPEC.md`, `TASKS.md`, `.claude/skills/next-task`, `.claude/settings.json`, CI with gitleaks, CodeQL, Dependabot for Actions, rulesets for `main` and `v*` tags, `docs/github-settings.md`, `scripts/apply-github-settings.sh`, `docs/recipes.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `README.md`, `.editorconfig`, `.gitignore`, `.gitleaks.toml` |
| `ts` | pnpm + strict TypeScript: `tsconfig.json`, `eslint.config.js`, `.npmrc`, `pnpm-workspace.yaml` (strict release age); optional Prettier (`PRETTIER`); CI job (typecheck, lint, test, build, audit); Dependabot for npm |
| `rust` | CI job (fmt, clippy, test, cargo deny); `deny.toml`; Dependabot for Cargo |
| `python` | uv + Python: a seed `pyproject.toml` in `PY_DIR` (exact pins, one-day `exclude-newer`, ruff, strict mypy with optional pydantic plugin, pytest); CI job (ruff, mypy, pytest, pip-audit); Dependabot for uv; CodeQL for Python |
| `compose` | Docker Compose: CI validates `COMPOSE_FILE` with `.env.example`, rejects ports beyond `127.0.0.1` and `env_file`, and builds every image (with `DOCKER_DIRS`, Dependabot also updates the Dockerfiles); Dependabot for the file's images; project-owned seeds for an allowlist `.dockerignore` and `.env.example`; `docker compose` permissions without `down -v` |
| `tauri` (requires `rust`, `ts`) | `.github/workflows/release.yml`: a `v*` tag builds AppImage, deb and rpm on Ubuntu 22.04 and drafts a GitHub Release, after checking the version in `tauri.conf.json`, `Cargo.toml` and `package.json` against the tag and a dated `CHANGELOG.md` section (the release notes); `SHA256SUMS`, build provenance while public, AppImage update information with a checked `.zsync`; optional signed updater files and `latest.json` (`TAURI_UPDATER`); a dry run by hand. CI's Rust job installs the system libraries in `.github/tauri-packages.txt` from a cache |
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

## Writing templates

Every file under `modules/<name>/files/` lands at the same path in the project.

- `{{VAR}}` is replaced by a variable. Names are upper case, so GitHub's `${{ github.ref }}` is left alone. A module declares its variables in `module.json` (`description`, optional `default`, optional `pattern` that a value must match). `DATE`, `YEAR`, `DEV_KIT_VERSION`, `CODEQL_LANGUAGES` and `ALLOWED_ACTIONS` are filled automatically from the enabled modules.
- `{{#ts}}` … `{{/ts}}` keeps lines only when `ts` is enabled, and `{{^ts}}` … `{{/ts}}` only when it isn't. With an upper-case name (`{{#BUILD_COMMAND}}`) the block depends on whether the variable is empty. A marker goes on its own line, or opens and closes within one line. Blocks nest.
- `settings.json` and `dependabot.yml` next to `module.json` are fragments, rendered like any template and then merged into `.claude/settings.json` and `.github/dependabot.yml`.
- `module.json` also takes `requires`, `codeql` (CodeQL languages), `actions` (third-party actions to allow), `owned`, `when`, which renders a file only while a variable is set or a module is enabled (`{ ".prettierrc.json": "PRETTIER" }`), and `paths`, which places a file at a templated path (`{ "pyproject.toml": "{{#PY_DIR}}{{PY_DIR}}/{{/PY_DIR}}pyproject.toml" }`). A variable with `"default": ""` may stay empty. Use `requires` only when a module cannot work without another one, not because the first project that used it had both.

A new module is a new directory. Add a test case if it changes `ci.yml`, then run `node --test`.

## Releasing

1. `node scripts/refresh-pins.mjs --write` moves the action pins in `modules/` to the newest release of their major version. Dependabot doesn't look inside templates. Check the gitleaks and actionlint image pins and the wrangler version in `deploy.yml` by hand.
2. `node --test`, and actionlint over `node scripts/render-all.mjs rendered` (CI does both).
3. Bump `VERSION`, date the `CHANGELOG.md` section, commit, and tag `vX.Y.Z`.

## License

[MIT](LICENSE)
