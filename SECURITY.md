# Security Policy

## Reporting a vulnerability

Please report vulnerabilities **privately**, through GitHub: on the repository's **Security** tab, choose **Report a vulnerability** ([private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)). Do not open a public issue or pull request for a vulnerability before it is fixed.

Include what you found, how to reproduce it, the version or commit, and the impact you see. You will get an acknowledgement within 7 days and a first assessment within 14 days. Once a fix is released, the advisory is published with credit to you, unless you prefer otherwise.

## Scope

The kit writes files into other people's repositories and Claude Code setups, so it counts as a vulnerability when:

- `install.sh` does more than it promises: it creates anything other than its two symbolic links, deletes or overwrites a file instead of moving it to `<name>.bak-<timestamp>`, downloads or runs code, needs root, or removes links that don't point into this kit.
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
4. **SkillSpector clean:** no HIGH or CRITICAL finding in CI's "Skill scan (SkillSpector)" job, with no rule in `.skillspector-baseline.yaml` for it. Baseline rules are only for the kit's own skills, each with a reason.
5. **Registered:** in `pins.json` (`vendored`: path, repository, upstream path, commit, license, checksum), so tests catch a local edit and the weekly check reports upstream changes.
6. **Updated by diff:** when the weekly check reports a new upstream commit, the change is read in the compare view it links to and taken in its own pull request, through the same steps; a vendored file is never edited in place.

SkillSpector runs from a reviewed release commit with its own lock file, static analysis only. A clean scan doesn't make a file safe: steps 3 and 6 are the review, the scan is a second pair of eyes.
