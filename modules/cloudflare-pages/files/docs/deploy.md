# Deploying {{NAME}}

wrangler runs through `npx` at the version pinned in `.github/workflows/deploy.yml`, so the deploy works the same whether or not the project has a `package.json`.

CI {{#BUILD_COMMAND}}builds the site with `{{BUILD_COMMAND}}` and {{/BUILD_COMMAND}}deploys `{{DIST_DIR}}/` to the Cloudflare Pages project `{{CF_PROJECT}}` ({{SITE_URL}}) once every check has passed on `main` (`.github/workflows/deploy.yml`, called from `ci.yml`). Only `main`'s newest commit is deployed, so an older run cannot roll the site back. A deploy can also be started by hand from the Actions tab ("Deploy", *Run workflow*); it refuses a commit whose CI has not passed.

After uploading, `scripts/check-live.mjs` fetches the live page and fails unless it is byte-for-byte the built one: Cloudflare features such as email obfuscation, Rocket Loader or Web Analytics rewrite pages and inject scripts. Turn those off for the zone (or add the page they break to the check's list after review).

## One-time setup

1. `{{DIST_DIR}}/` holds only what is published, with `index.html` at its top. {{^BUILD_COMMAND}}Without a build step, keep the pages in that folder (never deploy the repository root: it holds `.git`, docs and workflows); the deploy refuses dotfiles, source maps and `node_modules` in it.{{/BUILD_COMMAND}}{{#BUILD_COMMAND}}The deploy refuses dotfiles, source maps and `node_modules` in it.{{/BUILD_COMMAND}} Add every page the site has to `PAGES` in `scripts/check-live.mjs`.
2. Create a Cloudflare API token with only **Cloudflare Pages: Edit** on this one account. In the token form: *Start from scratch*, then *Start with an Account policy*, pick this account rather than "All accounts", search "Pages" and choose **Cloudflare Pages: Edit** (read access comes with it; *Account Custom Pages* and *Access: Custom Pages* are something else). Give it an expiry of about a year and record the date under "Applied" in `docs/github-settings.md`, so the deploy doesn't fail by surprise. An *Account API token*, owned by the account rather than your user, is the alternative when others run the account too.
3. Add the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`: `gh secret set CLOUDFLARE_API_TOKEN` (it prompts, so the value stays out of the shell history).
4. The first deploy creates the Direct Upload project `{{CF_PROJECT}}`. Attach the custom domain in the Cloudflare dashboard (Pages → `{{CF_PROJECT}}` → Custom domains).
5. If the site was deployed by Cloudflare's Git integration before, move the custom domain over and turn off that project's automatic deployments, so only CI deploys.

## Headers

Security and cache headers live in a `_headers` file at the top of `{{DIST_DIR}}/` (with Vite, put it in `public/` so the build copies it). A strict starting point:

```
/*
  Content-Security-Policy: default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

After every deploy, `scripts/check-live.mjs` checks that each page carries the headers the `/*` rule sets, so a `_headers` file that drops out of the build fails the deploy. By hand: `curl -sI {{SITE_URL}}/`.

## Pitfalls

- **Unknown paths return the home page.** Without a `404.html` at the top of `{{DIST_DIR}}/`, Pages treats the site as a single-page app and answers every unknown path, typos in API paths included, with `index.html` and status 200. Ship a `404.html`. With Vite it is a second entry, `build.rolldownOptions.input` in Vite 8 (`rollupOptions` is deprecated, and typescript-eslint's `no-deprecated` fails on it). Inline `<style>` breaks a CSP with `default-src 'self'`, so the 404 page uses the site's stylesheet.
- **`*.pages.dev` may be unreachable from your machine.** Some networks reset the TLS handshake for `*.pages.dev` hosts while a browser (with encrypted DNS) still opens them. When `curl` fails that way, the deploy's `check-live.mjs` in CI is the proof; check the site in a browser, and once on mobile data.
- **`wrangler pages dev` keeps its cache.** Responses stored with the Cache API (`caches.default`) stay in `.wrangler/state` across restarts, so after changing headers the first requests can show the old response. Test such changes with a request that wasn't cached (another query), or start from a fresh `.wrangler/`.
{{#FUNCTIONS}}

## Pages Functions

Functions live in `functions/` at the repository root: `wrangler pages deploy` bundles them from the directory it runs in, together with `{{DIST_DIR}}/`.

{{#ts}}
- `functions/tsconfig.json` types them against `@cloudflare/workers-types`. Add that package as a devDependency at a version at least a day old: it is released almost daily, and CI rejects versions younger than the release age. Add `tsc -p functions` to the `typecheck` script once the first function exists; on an empty folder it fails with "No inputs were found".
{{/ts}}
- `_headers` applies to static files only. A Function sets its own security headers (at least `X-Content-Type-Options: nosniff`, and a CSP if it returns HTML).
- A function with only `onRequestGet` lets `HEAD` and other methods fall through to the static site. Export `onRequest`, branch on `request.method`, and answer anything else with `405` and an `Allow` header.
- Give the API a catch-all, `functions/api/[[path]].ts`, that answers with a JSON `404`, so a mistyped API path doesn't return the home page.
{{/FUNCTIONS}}
