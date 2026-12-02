# Recipes

Procedures for recurring Git, CI and Dependabot situations in {{NAME}}. The `next-task` skill points here; read the recipe you need, not the whole file. Commands that change GitHub state (merging, commenting, tagging) are the owner's to run.

## Watching CI after a push

`gh run list --commit` needs the full SHA; a short one returns nothing.

```bash
sha=$(git rev-parse HEAD)
gh run list --commit "$sha" --json databaseId,workflowName,status,conclusion
gh run watch <databaseId> --exit-status
```

- Runs take a few seconds to appear. If the list is empty, wait and ask again before concluding nothing ran.
- Watch every workflow the commit started: CI and CodeQL are separate workflows, and a release or tag should wait for both.
- CI cancels a running build when a newer commit arrives on the same branch (`cancel-in-progress`). Watch the newest commit; a `cancelled` run of a commit that was superseded is expected, not a failure.

## Dependabot pull requests

- **Several PRs on one lockfile.** They conflict once the first is merged. Merge one, comment `@dependabot rebase` on each of the others, and merge each only after its CI is green again.
- **PRs opened while `main` was red** (for example before the first manifest existed) keep their failing run. After `main` is fixed, comment `@dependabot rebase` before merging.
- **Every PR red because of one advisory.** When the audit step fails on a transitive advisory, no Dependabot PR can pass. Open one PR yourself that takes the stuck updates together and fixes the advisory with an exact-pinned override in the package manager, explain the override in the PR body, and merge it once green. Dependabot closes the PRs it superseded by itself.
- **Grouped updates that are too big** (a new major of a runtime, a mainline release line): add an `ignore` rule in `.github/dependabot.yml` rather than closing the PR again and again. Dependabot closes the superseded PR when the config changes.

## Docker images

- **Pin base images by tag and index digest:** `FROM python:3.13.5-slim@sha256:…`. Take the digest from the top `Digest:` line of `docker buildx imagetools inspect <tag>`, which is the multi-arch index. A platform manifest digest stops matching the tag.
- **Dependabot `docker` PRs:** the `docker` CI job builds every image in `DOCKER_DIRS`, so a green PR has built the new base. A major (or a Python or nginx minor) is ignored in `.github/dependabot.yml`; move it by hand together with CI and the code.
- **Versions Dependabot never touches:** inputs such as `node-version` or a setup action's `version:` don't move with the images. When an image moves a tool (a new Node or uv in the base image), update the matching input in the workflows in the same PR; the comment next to each input names what it follows.
- **Build context:** a `.dockerignore` that starts with `*` and lists what the image needs with `!` entries keeps `.env` and other local files out of the context, whatever is added to the directory later.

## No force-push

Force-pushing is denied and the `main` ruleset blocks non-fast-forward pushes. When a branch must be rebased after its base changed:

1. Rebase locally onto the new base.
2. Push the result under a new branch name (`feat/x-2`) and open a new PR.
3. Close the old PR with a comment that links the new one.

## Releases on a branch

For a release that collects several tasks:

1. One branch, `feat/<version>`, with a draft PR whose body holds a checklist with one line per task.
2. Each task is committed and pushed to that branch after approval, and ticked in the PR body.
3. The release commit (CHANGELOG section with the date, version files) goes on the same branch; then mark the PR ready.
4. Give the owner the merge command with an explicit subject and body, otherwise the squash message concatenates every commit message:
   ```bash
   gh pr merge <N> --squash --subject "feat: release <version> (#<N>)" --body "<summary>"
   ```
5. Before the owner tags, wait until CI and CodeQL are green on `main` for the merge commit (see "Watching CI after a push").

## Cleaning up branches after squash merges

`git branch -d` refuses squash-merged branches, because their commits never reached `main`. Delete only branches whose tip is exactly what the PR merged:

```bash
git fetch --prune
git for-each-ref --format='%(refname:short) %(upstream:track)' refs/heads | grep '\[gone\]'
gh pr list --state all --head <branch> --json number,state,headRefOid
git rev-parse <branch>    # must equal headRefOid of a MERGED PR
git branch -D <branch>    # only then
```

Check `git worktree list` as well. A worktree whose directory is gone and whose lock names a process that no longer runs is left over from a dead session: `git worktree unlock <path>`, then `git worktree prune`.

## Moving to a new Node major

1. `node-version` in every workflow (CI, deploy, release); Dependabot doesn't change it.
2. `@types/node` to the same major. If `.github/dependabot.yml` ignores `@types/node` majors, comment `@dependabot unignore @types/node` on a Dependabot PR at the same time, or update it by hand.
3. `engines` in `package.json`, and any `.nvmrc` or `.node-version`.
4. Run the full checks locally on the new major before pushing. Known surprises: Node 25 and later warn when code probes the global `localStorage` without `--localstorage-file` (some libraries do at import time; `test: { execArgv: ['--no-experimental-webstorage'] }` in that package's `vitest.config.ts` silences it), and distribution Node packages built with small ICU fall back to `en-US` for every locale, so locale tests fail until the full-ICU package is installed.
