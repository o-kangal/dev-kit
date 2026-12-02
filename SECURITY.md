# Security Policy

## Reporting a vulnerability

Please report vulnerabilities **privately**, through GitHub: on the repository's **Security** tab, choose **Report a vulnerability** ([private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)). Do not open a public issue or pull request for a vulnerability before it is fixed.

Include what you found, how to reproduce it, the version or commit, and the impact you see. You will get an acknowledgement within 7 days and a first assessment within 14 days. Once a fix is released, the advisory is published with credit to you, unless you prefer otherwise.

## Scope

The kit writes files into other people's repositories and Claude Code setups, so it counts as a vulnerability when:

- `install.sh` does more than it promises: it creates anything other than its two symbolic links, deletes or overwrites a file instead of moving it to `<name>.bak-<timestamp>`, downloads or runs code, needs root, or removes links that don't point into this kit. The one exception is CC Safety Net, and only when the user says yes: Claude Code installs it from `marketplace/` at the pinned commit, and the installer runs its hook once to check it blocks; installing anything else, another commit, or without consent is a vulnerability.
- The renderer (`bin/dev-kit.mjs`) overwrites a file, or writes outside the target project.
- A template ships an insecure default into the projects it sets up. Examples: a workflow with broader `permissions` than it needs, a `pull_request_target` or other trigger that runs untrusted code with secrets, an action that isn't pinned to a commit SHA, Claude permissions in `settings.json` that allow destructive or exfiltrating commands without asking, or a `.gitignore` / gitleaks setup that lets secrets through.
- The `dev-kit` skill or `global/CLAUDE.md` tells Claude to change state outside the repository (GitHub settings, secrets, publishing) without the user's approval.

Out of scope: issues in GitHub Actions, Docker images or other tools the templates reference, without an effect on the kit (report those upstream), and missing hardening without a concrete attack.

## Supported versions

Only the latest release (and `main`) receives security fixes. Projects set up with an older version get the fixes through `/dev-kit update`.

## For maintainers

Checks that run on every change: the test suite (`node --test`), actionlint and zizmor over the kit's own workflows and every rendered module combination, SkillSpector over every skill in the kit, and gitleaks over the full history. `node scripts/refresh-pins.mjs --check` runs weekly and fails when a pin in `pins.json` is behind.

## Third-party code in the kit

The kit hands its skills and templates to Claude in other people's projects, so a third-party skill, hook or rule set enters the kit only when all of these hold:

1. **Pinned:** copied from a full commit SHA (a release's commit when there are releases), never a branch or `latest`, and released at least a day before it is taken.
2. **Licensed:** under a license compatible with the kit's MIT license (MIT, Apache-2.0, BSD, ISC, CC0, CC-BY-4.0), with its license file and the upstream URL kept next to it.
3. **Read in full:** every file, before the commit, by the person committing it. Instructions that reach outside the task (network calls, credential paths, telling the agent to ignore or hide something) are reasons to leave it out, whatever a scanner says.
4. **SkillSpector clean:** no HIGH or CRITICAL finding in CI's "Skill scan (SkillSpector)" job. Glob rules in `.skillspector-baseline.yaml` are only for the kit's own skills, each with a reason. A third-party false positive may be accepted only in `.skillspector-third-party.yaml`, as an exact fingerprint that quotes the line and says why: a fingerprint is bound to the file's content and the SkillSpector version, so any upstream change or new scanner brings the finding back for review.
5. **Registered:** in `pins.json` (`vendored`: path, repository, upstream path, commit, license, checksum; or a pin with the commit, for a plugin Claude Code fetches), so tests catch a local edit and the weekly check reports upstream changes.
6. **Updated by diff:** when the weekly check reports a new upstream commit, the change is read in the compare view it links to and taken in its own pull request, through the same steps; a vendored file is never edited in place.

SkillSpector runs from a reviewed release commit with its own lock file, static analysis only. A clean scan doesn't make a file safe: steps 3 and 6 are the review, the scan is a second pair of eyes.

The OWASP skill in the `security` module (agamm/claude-code-owasp at `e6ba0f4`) was taken this way: four Markdown files, no scripts, read in full. SkillSpector flags it HIGH, as it quotes the patterns it teaches reviewers to flag (`curl | sh`, privileged containers, a Docker socket mount); each such line is an exact fingerprint in `.skillspector-third-party.yaml`, and so are the scanner's notes that its parser could not resolve every example in two of the reference files.

Built code (a bundled plugin) is read through its source: the pinned tree must be what the release's own workflow built from the tag, checked by rebuilding it from the tag and comparing every file, and the source is read for what it reaches outside the task (network, processes, files it writes). CC Safety Net v2.9.0 was taken this way: its plugin tree, rebuilt from `v2.9.0` with `bun run build:plugin`, matches commit `d678097` file for file; the hook loads no network module, runs only `git config` (and `getconf` on macOS), and writes only its own redacted audit log under `~/.cc-safety-net/logs`.
