// `node --test`: renders every module combination and checks the output and the script's rules.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { check, init, loadModules, render, renderProject } from '../bin/dev-kit.mjs';

const VARS = {
  NAME: 'Demo',
  DESCRIPTION: 'A demo project.',
  REPO: 'o-kangal/demo',
  SITE_URL: 'https://demo.example',
  CF_PROJECT: 'demo',
};
const quiet = () => {};
const scratch = mkdtempSync(join(tmpdir(), 'dev-kit-test-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** Every subset of the optional modules. */
function combinations() {
  const optional = [...loadModules().keys()].filter((name) => name !== 'core');
  return Array.from({ length: 2 ** optional.length }, (_, mask) => optional.filter((_, i) => mask & (1 << i)));
}

/** A one-segment gitignore pattern (`*` within a name) as a regular expression. */
const segment = (pattern) => new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);

/**
 * Secret files stay unreadable for the agent, and `.env.example` stays readable: Claude Code applies
 * a `!` deny only to the rules listed before it, so every rule that matches the example comes first.
 */
function assertSecretReadsDenied(deny) {
  for (const rule of ['Read(.env)', 'Read(.env.*)', 'Read(*.pem)', 'Read(*.key)', 'Read(~/.ssh/**)', 'Read(~/.aws/**)']) {
    assert.ok(deny.includes(rule), `${rule} is not denied`);
  }
  const carveOut = deny.indexOf('Read(!.env.example)');
  assert.ok(carveOut >= 0, '.env.example is not carved out of the .env denies');
  const reads = deny.map((rule, index) => ({ index, pattern: /^Read\(([^!~/][^/]*)\)$/.exec(rule)?.[1] })).filter(({ pattern }) => pattern);
  for (const { index, pattern } of reads) {
    if (segment(pattern).test('.env.example')) assert.ok(index < carveOut, `Read(${pattern}) comes after the .env.example carve-out`);
  }
  for (const secret of ['.env', '.env.local', '.env.production.local', 'id_rsa.pem', 'server.key']) {
    assert.ok(reads.some(({ pattern }) => segment(pattern).test(secret)), `${secret} is readable`);
  }
}

describe('render', () => {
  const enabled = new Set(['core', 'ts']);
  test('keeps blocks of enabled modules and drops the others', () => {
    assert.equal(render('a\n{{#ts}}\nb\n{{/ts}}\n{{#rust}}\nc\n{{/rust}}\n{{^rust}}\nd\n{{/rust}}', enabled, {}), 'a\nb\nd');
  });
  test('handles inline blocks', () => {
    assert.equal(render('x{{#ts}} ts{{/ts}}{{#rust}} rust{{/rust}}{{^rust}} no-rust{{/rust}}.', enabled, {}), 'x ts no-rust.');
  });
  test('keeps variable blocks only when the variable is not empty', () => {
    const text = '{{#BUILD}}\nrun: {{BUILD}}\n{{/BUILD}}\n{{^BUILD}}\nno build\n{{/BUILD}}\nx{{#BUILD}} y{{/BUILD}}';
    assert.equal(render(text, enabled, { BUILD: 'make' }), 'run: make\nx y');
    assert.equal(render(text, enabled, { BUILD: '' }), 'no build\nx');
    assert.throws(() => render('{{#NOPE}}\n{{/NOPE}}', enabled, {}), /unknown variable/);
  });
  test('replaces variables but leaves GitHub expressions alone', () => {
    assert.equal(render('{{NAME}} ${{ github.ref }}', enabled, { NAME: 'Demo' }), 'Demo ${{ github.ref }}');
  });
  test('rejects unknown variables and unbalanced blocks', () => {
    assert.throws(() => render('{{NOPE}}', enabled, {}), /unknown variable/);
    assert.throws(() => render('{{#ts}}\n', enabled, {}), /never closed/);
    assert.throws(() => render('{{#ts}}\n{{/rust}}', enabled, {}), /closes/);
    assert.throws(() => render('a {{#ts}} b', enabled, {}), /own line/);
  });
});

describe('every module combination', () => {
  for (const modules of combinations()) {
    test(modules.join(', ') || 'core only', () => {
      const { files, mods } = renderProject(modules, VARS);
      // Modules a requested one brings with it (tauri brings rust and ts) count as enabled.
      const enabled = mods.map((mod) => mod.name);
      for (const [path, content] of files) {
        assert.doesNotMatch(content, /\{\{[#^/]?[A-Za-z][A-Za-z0-9_-]*\}\}/, `${path} has a leftover template marker`);
        if (path.endsWith('.json') && path !== 'scripts/tsconfig.json') assert.doesNotThrow(() => JSON.parse(content), `${path} is not valid JSON`);
        assert.ok(content.endsWith('\n'), `${path} has no final newline`);
      }
      const settings = JSON.parse(files.get('.claude/settings.json'));
      assert.ok(settings.permissions.deny.includes('Edit(AGENTS.md)'));
      assert.equal(new Set(settings.permissions.allow).size, settings.permissions.allow.length, 'duplicate allow rules');
      assertSecretReadsDenied(settings.permissions.deny);
      // Files the agent may not read are kept out of git as well, with the same exception.
      const ignored = files.get('.gitignore').split('\n');
      for (const rule of settings.permissions.deny) {
        const pattern = /^Read\((!?[^~/][^/]*)\)$/.exec(rule)?.[1];
        if (pattern) assert.ok(ignored.includes(pattern), `${pattern} is denied to the agent but not in .gitignore`);
      }
      const ci = files.get('.github/workflows/ci.yml');
      assert.equal(ci.includes('  web:'), enabled.includes('ts'));
      assert.equal(ci.includes('  site:'), enabled.includes('cloudflare-pages') && !enabled.includes('ts'));
      assert.equal(ci.includes('  rust:'), enabled.includes('rust'));
      // Every project audits its workflows, and a deploy waits for that audit.
      assert.match(ci, /^ {2}workflows:\n {4}name: Workflow audit \(zizmor\)$/m);
      if (enabled.includes('cloudflare-pages')) assert.match(ci, /^ {6}- security\n {6}- workflows\n/m);
      // A pull request needs exactly CI's jobs, by name and from GitHub Actions; never Deploy, which
      // doesn't run on pull requests, so requiring it would block every merge.
      const jobs = [...ci.matchAll(/^ {2}([\w-]+):\n {4}name: (.+)$/gm)].filter(([, id]) => id !== 'deploy').map(([, , name]) => name);
      const { rules } = JSON.parse(files.get('.github/rulesets/main.json'));
      const checks = rules.find((rule) => rule.type === 'required_status_checks').parameters.required_status_checks;
      assert.deepEqual(checks.map((check) => check.context).sort(), jobs.sort());
      assert.ok(checks.every((check) => check.integration_id === 15368), 'every required check must come from GitHub Actions');
      assert.deepEqual(rules.find((rule) => rule.type === 'pull_request').parameters.allowed_merge_methods, ['squash']);
      assert.equal(files.has('.github/workflows/deploy.yml'), enabled.includes('cloudflare-pages'));
      assert.equal(files.has('.github/workflows/release.yml'), enabled.includes('tauri'));
      // Every action is pinned to a full commit SHA.
      for (const content of [...files].filter(([p]) => p.startsWith('.github/workflows/')).map(([, c]) => c)) {
        for (const [, ref] of content.matchAll(/uses: ([^\s#]+)/g)) {
          if (!ref.startsWith('./')) assert.match(ref, /@[0-9a-f]{40}$/, `${ref} is not pinned to a SHA`);
        }
      }
    });
  }
  test('cloudflare-pages works without a language module or a build', () => {
    const { mods, files } = renderProject(['cloudflare-pages'], { ...VARS, DIST_DIR: 'site' });
    assert.deepEqual(mods.map((mod) => mod.name), ['core', 'cloudflare-pages']);
    const deploy = files.get('.github/workflows/deploy.yml');
    assert.doesNotMatch(deploy, /pnpm/);
    assert.doesNotMatch(deploy, /Build for production/);
    assert.match(deploy, /wrangler pages deploy site /);
    assert.match(files.get('.github/workflows/ci.yml'), /^ {2}site:$/m);
  });
  test('a build command is run by CI and the deploy', () => {
    const { files } = renderProject(['cloudflare-pages'], { ...VARS, BUILD_COMMAND: 'hugo --minify' });
    assert.match(files.get('.github/workflows/deploy.yml'), /Build for production[\s\S]*hugo --minify/);
    assert.match(files.get('.github/workflows/ci.yml'), /hugo --minify/);
  });
  test('module order does not depend on the order asked for', () => {
    const a = renderProject(['rust', 'cloudflare-pages'], VARS).files;
    const b = renderProject(['cloudflare-pages', 'rust'], VARS).files;
    assert.deepEqual([...a], [...b]);
  });
});

describe('project setup defaults', () => {
  test('private notes are ignored and tasks carry a human step', () => {
    const { files } = renderProject([], VARS);
    assert.match(files.get('.gitignore'), /^docs\/private\/$/m);
    assert.match(files.get('TASKS.md'), /\*\*Human Step:\*\* None/);
    assert.match(files.get('.claude/skills/next-task/SKILL.md'), /Human Step/);
    assert.doesNotMatch(files.get('TASKS.md'), /resolve before Task 1/);
  });
});

describe('TS_DIR', () => {
  test('defaults to the repository root', () => {
    const { files } = renderProject(['ts'], VARS);
    assert.deepEqual(JSON.parse(files.get('tsconfig.json')).include, ['src', 'tests', '*.config.ts']);
    assert.deepEqual(JSON.parse(files.get('tsconfig.json')).exclude, ['tests/fixtures'], 'fixtures are data, not checked code');
    const { allow } = JSON.parse(files.get('.claude/settings.json')).permissions;
    assert.ok(allow.includes('Edit(src/**)'));
    // pnpm-workspace.yaml holds allowBuilds and the release-age settings, also at the root.
    assert.ok(allow.includes('Edit(pnpm-workspace.yaml)'));
    assert.ok(allow.includes('Edit(*.html)'));
    assert.doesNotMatch(files.get('pnpm-workspace.yaml'), /packages:/);
  });
  test('moves the paths into the subdirectory', () => {
    const { files } = renderProject(['ts'], { ...VARS, TS_DIR: 'apps/web' });
    assert.deepEqual(JSON.parse(files.get('tsconfig.json')).include, ['apps/web/src', 'apps/web/tests', 'apps/web/*.config.ts']);
    assert.deepEqual(JSON.parse(files.get('tsconfig.json')).exclude, ['apps/web/tests/fixtures']);
    assert.match(files.get('eslint.config.js'), /'apps\/web\/tests\/\*\*'/);
    const { allow } = JSON.parse(files.get('.claude/settings.json')).permissions;
    for (const rule of ['Edit(apps/web/src/**)', 'Edit(apps/web/package.json)', 'Edit(apps/web/vite.config.ts)', 'Edit(apps/web/*.html)', 'Edit(pnpm-workspace.yaml)', 'Edit(package.json)']) assert.ok(allow.includes(rule), rule);
    assert.match(files.get('pnpm-workspace.yaml'), /^packages:\n {2}- apps\/web$/m);
    assert.ok(!allow.includes('Edit(src/**)'));
  });
  test('rejects paths that would break the templates', () => {
    for (const value of ['frontend/', './frontend', '../frontend', '/frontend']) {
      assert.throws(() => renderProject(['ts'], { ...VARS, TS_DIR: value }), /Invalid variables[\s\S]*TS_DIR/, value);
    }
  });
});

/**
 * Whether a `Bash(...)` rule matches a command the way Claude Code documents it: `*` matches any
 * text, spaces included, and a trailing ` *` that is the only wildcard also matches the bare command.
 */
function bashRuleMatches(rule, command) {
  const pattern = /^Bash\((.*)\)$/.exec(rule)?.[1];
  if (pattern === undefined) return false;
  const regex = (text) => new RegExp(`^${text.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's');
  const bare = pattern.endsWith(' *') && pattern.indexOf('*') === pattern.length - 1 && pattern.slice(0, -2) === command;
  return bare || regex(pattern).test(command);
}

describe("the kit's own ruleset", () => {
  test('requires exactly the jobs of its CI, from GitHub Actions', () => {
    const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const jobs = [...ci.matchAll(/^ {2}([\w-]+):\n {4}name: (.+)$/gm)].map(([, , name]) => name);
    const { rules } = JSON.parse(readFileSync(new URL('../.github/rulesets/main.json', import.meta.url), 'utf8'));
    const checks = rules.find((rule) => rule.type === 'required_status_checks').parameters.required_status_checks;
    assert.deepEqual(checks.map((check) => check.context).sort(), jobs.sort());
    assert.ok(checks.every((check) => check.integration_id === 15368));
  });
});

describe('CC Safety Net policy', () => {
  test('every project commits a strict policy it owns', () => {
    for (const modules of [[], combinations().at(-1)]) {
      const { files, owned } = renderProject(modules, VARS);
      assert.deepEqual(JSON.parse(files.get('.cc-safety-net/policy.json')), { version: 1, safety: { level: 'strict' } });
      assert.ok(owned.has('.cc-safety-net/policy.json'));
    }
  });
  test('the kit applies the same policy to itself', () => {
    const own = readFileSync(new URL('../.cc-safety-net/policy.json', import.meta.url), 'utf8');
    assert.equal(own, renderProject([], VARS).files.get('.cc-safety-net/policy.json'));
  });
  test("its read-only commands stay allowed where npx is (core without ts)", () => {
    const { deny } = JSON.parse(renderProject([], VARS).files.get('.claude/settings.json')).permissions;
    for (const command of ['npx -y cc-safety-net@2.9.0 policy check proposal.json', 'npx -y cc-safety-net@2.9.0 explain "git status"']) {
      assert.ok(!deny.some((rule) => bashRuleMatches(rule, command)), `${command} is denied`);
    }
  });
});

describe('security', () => {
  const pins = JSON.parse(readFileSync(new URL('../pins.json', import.meta.url), 'utf8'));
  const owasp = pins.vendored.find((entry) => entry.repo === 'agamm/claude-code-owasp');
  const target = '.claude/skills/owasp-security/';
  const vendored = (path) => readFileSync(new URL(`../${owasp.path}/${path}`, import.meta.url), 'utf8');
  test('renders the vendored OWASP skill byte for byte, kit-managed', () => {
    const { files, owned } = renderProject(['security'], VARS);
    const skill = [...files.keys()].filter((path) => path.startsWith(target)).sort();
    assert.deepEqual(skill.map((path) => path.slice(target.length)), [
      'LICENSE', 'SKILL.md', 'UPSTREAM.md',
      'reference/config-and-supply-chain.md', 'reference/languages.md', 'reference/owasp-report.md', 'reference/review-checklist.md',
    ]);
    for (const path of skill) {
      assert.equal(files.get(path), vendored(path.slice(target.length)), `${path} differs from the vendored file`);
      assert.ok(!owned.has(path), `${path} is project-owned, so updates would not bring upstream changes`);
    }
  });
  test('names its upstream commit and license next to the skill', () => {
    assert.match(vendored('UPSTREAM.md'), new RegExp(`https://github\\.com/${owasp.repo}\\b[^]*\`${owasp.commit}\`[^]*\`${owasp.upstreamPath}\``));
    assert.match(vendored('LICENSE'), /^MIT License\n/);
  });
  test('the security-audit skill is kit-managed, runs only when asked, and uses the OWASP skill beside it', () => {
    const { files, owned } = renderProject(['security'], VARS);
    const skill = files.get('.claude/skills/security-audit/SKILL.md');
    const front = /^---\n([^]*?)\n---\n/.exec(skill)[1];
    assert.match(front, /^name: security-audit$/m);
    assert.match(front, /^disable-model-invocation: true$/m);
    assert.ok(!owned.has('.claude/skills/security-audit/SKILL.md'));
    assert.match(skill, /`owasp-security`/);
    assert.ok(files.has('.claude/skills/owasp-security/SKILL.md'));
  });
  test('git ignores the audit report and its run directory in a rendered project', () => {
    const dir = join(scratch, 'security-audit');
    init(dir, { modules: ['security'], vars: VARS, log: quiet });
    spawnSync('git', ['init', '-q', dir]);
    const skill = readFileSync(join(dir, '.claude/skills/security-audit/SKILL.md'), 'utf8');
    assert.match(skill, /git check-ignore -q docs\/private\/security\/<YYYY-MM-DD>\.md/);
    for (const path of ['docs/private/security/2026-12-03.md', 'docs/private/security/2026-12-03/candidates/1.md']) {
      assert.equal(spawnSync('git', ['-C', dir, 'check-ignore', '-q', path]).status, 0, `${path} is not ignored`);
    }
  });
  test('the skill is denied to edits, and absent without the module', () => {
    const deny = JSON.parse(renderProject(['security'], VARS).files.get('.claude/settings.json')).permissions.deny;
    assert.ok(deny.includes('Edit(.claude/skills/owasp-security/**)'));
    assert.ok(![...renderProject([], VARS).files.keys()].some((path) => path.startsWith(target)));
  });
});

describe('destructive commands', () => {
  // Every module at once, so their allow rules are checked against the denies too.
  const { deny, allow } = JSON.parse(renderProject(combinations().at(-1), VARS).files.get('.claude/settings.json')).permissions;
  const denied = (command) => deny.some((rule) => bashRuleMatches(rule, command));
  test('are denied in the forms agents write them', () => {
    for (const command of [
      'rm -rf build', 'rm -fr build', 'rm -r build', 'rm -R build', 'rm -Rf build', 'rm -rfv build', 'rm -r -f build', 'rm -f -r build', 'rm --recursive build',
      'find . -name "*.tmp" -delete', 'find . -type f -exec rm {} +', 'find src -execdir rm -f {} ;',
      'git clean -fdx', 'git clean -f', 'git checkout -- .', 'git checkout HEAD -- src/app.ts', 'git checkout .', 'git checkout -f main',
      'git restore .', 'git restore src/app.ts', 'git switch -f main', 'git switch --discard-changes main', 'git stash drop', 'git stash clear',
      'git reset --hard HEAD~1', 'git push --force', 'git push --force-with-lease', 'git push -f origin main', 'git push origin +main',
      // CC Safety Net's own installer fetches the unpinned upstream plugin.
      'npx -y cc-safety-net@latest update', 'npx -y cc-safety-net install --claude-code', 'npx cc-safety-net update',
    ]) {
      assert.ok(denied(command), `${command} is not denied`);
    }
  });
  test('leave everyday commands alone', () => {
    for (const command of [
      'rm notes.txt', 'rm -f dist/server.js', 'find . -name "*.ts"', 'git status', 'git diff', 'git checkout main', 'git checkout -b feat/x',
      'git switch main', 'git stash', 'git stash pop', 'git push origin main', 'git push -u origin feat/x', 'git reset -- src/app.ts', 'git clean-up-notes',
    ]) {
      assert.ok(!denied(command), `${command} is denied`);
    }
  });
  test('no allowed command is shadowed by a deny', () => {
    for (const rule of allow.filter((rule) => rule.startsWith('Bash('))) {
      const example = rule.slice(5, -1).replaceAll('*', '').trim();
      assert.ok(!denied(example), `${rule} is allowed, but ${example} is denied`);
    }
  });
});

describe('project additions', () => {
  const project = { permissions: { allow: ['Edit(backend/**)'], deny: ['Bash(uv add *)'] }, actions: ['astral-sh/setup-uv@*'] };
  const withProject = (name) => {
    const dir = join(scratch, name);
    init(dir, { vars: VARS, log: quiet });
    const path = join(dir, '.dev-kit.json');
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), project }));
    return dir;
  };
  test('are merged into the settings and survive a rerun', () => {
    const dir = withProject('extras');
    rmSync(join(dir, '.claude/settings.json'));
    rmSync(join(dir, 'docs/github-settings.md'));
    assert.deepEqual(check(dir, { log: quiet }).differs, ['scripts/apply-github-settings.sh'], 'the script lists the old actions until it is re-rendered');
    rmSync(join(dir, 'scripts/apply-github-settings.sh'));
    init(dir, { log: quiet });
    const { permissions } = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
    assert.ok(permissions.allow.includes('Edit(backend/**)'));
    assert.ok(permissions.deny.includes('Bash(uv add *)'));
    assert.ok(permissions.deny.includes('Edit(AGENTS.md)'), 'module rules stay');
    assertSecretReadsDenied(permissions.deny);
    assert.match(readFileSync(join(dir, 'docs/github-settings.md'), 'utf8'), /astral-sh\/setup-uv@\*/);
    assert.match(readFileSync(join(dir, 'scripts/apply-github-settings.sh'), 'utf8'), /astral-sh\/setup-uv@\*/);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, '.dev-kit.json'), 'utf8')).project, project);
    const report = check(dir, { log: quiet });
    assert.deepEqual(report.differs, []);
    assert.deepEqual(report.missing, []);
  });
  test('must be lists of strings', () => {
    const dir = withProject('bad-extras');
    const path = join(dir, '.dev-kit.json');
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), project: { actions: 'owner/repo@*' } }));
    assert.throws(() => check(dir, { log: quiet }), /must be lists of strings/);
  });
});

describe('unlisted actions', () => {
  const SHA = 'a'.repeat(40);
  const workflow = (...refs) => `jobs:\n  a:\n    steps:\n${refs.map((ref) => `      - uses: ${ref}\n`).join('')}      # - uses: commented/out@${SHA}\n`;
  test('no module combination uses an action it does not allow', () => {
    combinations().forEach((modules, index) => {
      const dir = join(scratch, `actions-${index}`);
      init(dir, { modules, vars: VARS, log: quiet });
      assert.deepEqual(check(dir, { log: quiet }).unlisted, [], modules.join(', ') || 'core only');
    });
  });
  test('reports third-party actions outside the list and ignores the others', () => {
    const dir = join(scratch, 'unlisted');
    init(dir, { modules: ['ts'], vars: VARS, log: quiet });
    writeFileSync(join(dir, '.github/workflows/extra.yml'), workflow(`astral-sh/setup-uv@${SHA}`, `pnpm/action-setup@${SHA}`, `actions/cache@${SHA}`, `github/codeql-action/init@${SHA}`, './.github/workflows/ci.yml', 'docker://alpine:3'));
    assert.deepEqual(check(dir, { log: quiet }).unlisted, [{ action: 'astral-sh/setup-uv', file: '.github/workflows/extra.yml' }]);
    const path = join(dir, '.dev-kit.json');
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), project: { actions: ['astral-sh/setup-uv@*'] } }));
    assert.deepEqual(check(dir, { log: quiet }).unlisted, []);
  });
});

describe('ts', () => {
  test('pnpm-workspace.yaml makes the release age strict and is project-owned', () => {
    const { files, owned } = renderProject(['ts'], VARS);
    assert.match(files.get('pnpm-workspace.yaml'), /^minimumReleaseAge: 1440\nminimumReleaseAgeStrict: true$/m);
    assert.ok(owned.has('pnpm-workspace.yaml'));
  });
  test('ESLint skips tool state and test fixtures', () => {
    const config = renderProject(['ts'], VARS).files.get('eslint.config.js');
    for (const glob of ['**/.wrangler/**', '**/.venv/**', '**/tests/fixtures/**']) assert.ok(config.includes(`'${glob}'`), glob);
  });
  test('Dependabot leaves @types/node and TypeScript majors alone', () => {
    const dependabot = renderProject(['ts'], VARS).files.get('.github/dependabot.yml');
    for (const name of ["'@types/node'", 'typescript']) assert.match(dependabot, new RegExp(`dependency-name: ${name}\\n {8}update-types: \\[version-update:semver-major\\]`), name);
  });
  test('PRETTIER adds the config and ignores every file the kit compares', () => {
    const off = renderProject(['ts'], VARS).files;
    assert.ok(!off.has('.prettierrc.json') && !off.has('.prettierignore'));
    const { files, owned } = renderProject(['ts', 'cloudflare-pages'], { ...VARS, PRETTIER: 'true' });
    assert.deepEqual(JSON.parse(files.get('.prettierrc.json')), { singleQuote: true, printWidth: 100 });
    const ignored = files.get('.prettierignore').split('\n').filter((line) => line.startsWith('/'));
    const compared = [...files.keys()].filter((path) => !owned.has(path) && path !== '.prettierignore').map((path) => `/${path}`);
    assert.deepEqual(ignored.filter((line) => !['/pnpm-lock.yaml', '/.dev-kit.json'].includes(line)).sort(), compared.sort());
    assert.ok(ignored.includes('/.github/workflows/ci.yml') && !ignored.includes('/README.md'));
    assert.throws(() => renderProject(['ts'], { ...VARS, PRETTIER: 'yes' }), /PRETTIER/);
  });
  test('PRETTIER is ignored without ts', () => {
    assert.ok(!renderProject([], { ...VARS, PRETTIER: 'true' }).files.has('.prettierignore'));
  });
});

describe('cloudflare-pages', () => {
  const PAGES_VARS = { ...VARS, DIST_DIR: 'dist' };
  test('FUNCTIONS allows editing them and adds the Workers tsconfig only with ts', () => {
    const plain = renderProject(['cloudflare-pages', 'ts'], PAGES_VARS).files;
    assert.ok(!plain.has('functions/tsconfig.json'));
    assert.ok(!JSON.parse(plain.get('.claude/settings.json')).permissions.allow.includes('Edit(functions/**)'));
    const withTs = renderProject(['cloudflare-pages', 'ts'], { ...PAGES_VARS, FUNCTIONS: 'true' }).files;
    assert.deepEqual(JSON.parse(withTs.get('functions/tsconfig.json')).compilerOptions.types, ['@cloudflare/workers-types']);
    assert.ok(JSON.parse(withTs.get('.claude/settings.json')).permissions.allow.includes('Edit(functions/**)'));
    assert.ok(!renderProject(['cloudflare-pages'], { ...PAGES_VARS, FUNCTIONS: 'true' }).files.has('functions/tsconfig.json'));
  });
  test('.wrangler/ is ignored', () => {
    assert.match(renderProject(['cloudflare-pages'], PAGES_VARS).files.get('.gitignore'), /^\.wrangler\/$/m);
    assert.doesNotMatch(renderProject([], VARS).files.get('.gitignore'), /wrangler/);
  });
  test('check-live reads the headers _headers sets for every path and reports the missing ones', async () => {
    const dir = join(scratch, 'check-live');
    init(dir, { modules: ['cloudflare-pages'], vars: PAGES_VARS, log: quiet });
    const { headersForEveryPath, missingHeaders } = await import(join(dir, 'scripts/check-live.mjs'));
    const expected = headersForEveryPath('# comment\n/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src \'self\'\n\n/assets/*\n  Cache-Control: immutable\n');
    assert.deepEqual(expected, [['x-content-type-options', 'nosniff'], ['content-security-policy', "default-src 'self'"]]);
    assert.deepEqual(missingHeaders(new Headers({ 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src *" }), expected), ['content-security-policy']);
    assert.deepEqual(missingHeaders(new Headers(), []), []);
  });
});

describe('python', () => {
  test('the seed pyproject.toml lands in PY_DIR and is project-owned', () => {
    const root = renderProject(['python'], VARS);
    assert.ok(root.files.has('pyproject.toml') && root.owned.has('pyproject.toml'));
    const sub = renderProject(['python'], { ...VARS, PY_DIR: 'backend' });
    assert.ok(sub.files.has('backend/pyproject.toml') && !sub.files.has('pyproject.toml'));
    assert.ok(sub.owned.has('backend/pyproject.toml'));
    assert.match(sub.files.get('backend/pyproject.toml'), /^exclude-newer = "1 day"$/m);
    assert.doesNotMatch(sub.files.get('backend/pyproject.toml'), /pydantic/);
    assert.match(renderProject(['python'], { ...VARS, PYDANTIC: 'true' }).files.get('pyproject.toml'), /^plugins = \["pydantic\.mypy"\]$/m);
  });
  test('CI, Dependabot, CodeQL and the commands follow PY_DIR', () => {
    const { files, vars } = renderProject(['python'], { ...VARS, PY_DIR: 'backend' });
    const ci = files.get('.github/workflows/ci.yml');
    assert.match(ci, /working-directory: backend\n/);
    assert.match(ci, /cache-dependency-glob: backend\/uv\.lock/);
    assert.match(files.get('.github/dependabot.yml'), /package-ecosystem: uv\n {4}directory: \/backend\n/);
    assert.match(vars.CODEQL_LANGUAGES, /python/);
    assert.match(files.get('AGENTS.md'), /`uv --directory backend run pytest`/);
    assert.match(renderProject(['python'], VARS).files.get('.github/workflows/ci.yml'), /working-directory: \.\n/);
  });
  test('rejects a PY_DIR that would break the templates', () => {
    for (const value of ['backend/', './backend', '../backend', '/backend']) assert.throws(() => renderProject(['python'], { ...VARS, PY_DIR: value }), /PY_DIR/, value);
  });
});

describe('DOCKER_DIRS', () => {
  const files = (DOCKER_DIRS) => renderProject(['cloudflare-pages'], { ...VARS, DOCKER_DIRS }).files;
  test('is off by default', () => {
    const { files: rendered } = renderProject([], VARS);
    assert.doesNotMatch(rendered.get('.github/workflows/ci.yml'), /docker build/);
    assert.doesNotMatch(rendered.get('.github/dependabot.yml'), /package-ecosystem: docker/);
  });
  test('adds the build job, makes deploy wait for it, and lists the directories for Dependabot', () => {
    const rendered = files('backend/api .');
    const ci = rendered.get('.github/workflows/ci.yml');
    assert.match(ci, /DIRS: backend\/api \.\n/);
    assert.match(ci, /needs:\n(?: {6}- \w+\n)*? {6}- docker\n/);
    assert.match(rendered.get('.github/dependabot.yml'), /package-ecosystem: docker\n {4}directories: \["\/backend\/api","\/"\]/);
  });
  test('rejects values that would break the workflow', () => {
    for (const bad of ['../x', '/abs', 'a;b', 'a  b', ' a']) assert.throws(() => files(bad), /DOCKER_DIRS/, bad);
  });
});

describe('compose', () => {
  test('one docker job that checks the rules and builds through Compose, also with DOCKER_DIRS', () => {
    for (const DOCKER_DIRS of ['', 'backend']) {
      const { files } = renderProject(['compose', 'cloudflare-pages'], { ...VARS, DOCKER_DIRS });
      const ci = files.get('.github/workflows/ci.yml');
      assert.equal(ci.match(/^ {2}docker:$/gm)?.length, 1, 'exactly one docker job');
      assert.match(ci, /COMPOSE_FILE: compose\.yaml\n/);
      assert.match(ci, /config --format json --no-env-resolution/);
      assert.match(ci, /docker compose --env-file \.env\.example build --pull/);
      assert.doesNotMatch(ci, /docker build --pull "\$dir"/, 'no second build per directory');
      assert.match(ci, /needs:\n(?: {6}- \w+\n)*? {6}- docker\n/);
    }
  });
  test('Dependabot covers the Compose images, and the Dockerfiles only through DOCKER_DIRS', () => {
    const without = renderProject(['compose'], VARS).files.get('.github/dependabot.yml');
    assert.match(without, /package-ecosystem: docker-compose\n {4}directory: \/\n/);
    assert.doesNotMatch(without, /package-ecosystem: docker\n/);
    const withDirs = renderProject(['compose'], { ...VARS, DOCKER_DIRS: 'backend' }).files.get('.github/dependabot.yml');
    assert.match(withDirs, /package-ecosystem: docker\n {4}directories: \["\/backend"\]/);
  });
  test('seeds an allowlist .dockerignore and .env.example, and the docs follow COMPOSE_FILE', () => {
    const { files, owned } = renderProject(['compose'], { ...VARS, COMPOSE_FILE: 'docker-compose.yml' });
    assert.match(files.get('.dockerignore'), /^\*$/m);
    assert.ok(owned.has('.dockerignore') && owned.has('.env.example'));
    assert.match(files.get('.github/workflows/ci.yml'), /COMPOSE_FILE: docker-compose\.yml\n/);
    assert.match(files.get('docs/recipes.md'), /validates `docker-compose\.yml`/);
    assert.match(files.get('AGENTS.md'), /never `-v`/);
    const { allow, deny } = JSON.parse(files.get('.claude/settings.json')).permissions;
    assert.ok(allow.includes('Edit(docker-compose.yml)') && allow.includes('Edit(.env.example)'));
    assert.ok(deny.includes('Bash(docker compose down*-v*)'));
    assert.ok(!allow.some((rule) => /^Bash\(docker compose \*\)$/.test(rule)), 'no blanket docker compose rule');
  });
  test('scans every built image with Grype, the same way in both Docker jobs', () => {
    const scan = (text) => text.slice(text.indexOf('      # Known vulnerabilities'), text.indexOf('exit "$status"'));
    const compose = renderProject(['compose'], VARS);
    const dirs = renderProject([], { ...VARS, DOCKER_DIRS: 'backend .' });
    const plain = renderProject([], VARS);
    for (const { files } of [compose, dirs]) {
      assert.match(files.get('.github/workflows/ci.yml'), /--only-fixed --fail-on high/);
      assert.match(files.get('.grype.yaml'), /^ignore: \[\]$/m);
    }
    assert.equal(scan(compose.files.get('.github/workflows/ci.yml')), scan(dirs.files.get('.github/workflows/ci.yml')));
    assert.ok(compose.owned.has('.grype.yaml') && dirs.owned.has('.grype.yaml'));
    assert.ok(!plain.files.has('.grype.yaml') && !plain.files.get('.github/workflows/ci.yml').includes('grype'));
  });
  test('without compose the Compose parts stay out', () => {
    const { files } = renderProject(['ts'], { ...VARS, DOCKER_DIRS: 'backend' });
    assert.doesNotMatch(files.get('.github/workflows/ci.yml'), /docker compose/);
    assert.doesNotMatch(files.get('docs/recipes.md'), /### Compose/);
    assert.ok(!files.has('.dockerignore') && !files.has('.env.example'));
  });
  test('rejects a COMPOSE_FILE that is not a Compose file at the root', () => {
    for (const bad of ['deploy/compose.yaml', 'compose.json', 'my-compose.yml', '']) {
      assert.throws(() => renderProject(['compose'], { ...VARS, COMPOSE_FILE: bad }), /COMPOSE_FILE/, bad);
    }
  });
});

describe('tauri', () => {
  test('brings rust and ts, a release workflow and the package list', () => {
    const { mods, files, owned } = renderProject(['tauri'], VARS);
    assert.deepEqual(mods.map((mod) => mod.name), ['core', 'rust', 'ts', 'tauri']);
    assert.ok(owned.has('.github/tauri-packages.txt'));
    assert.doesNotMatch(files.get('.github/tauri-packages.txt'), /#/, 'xargs would install comments as packages');
    const release = files.get('.github/workflows/release.yml');
    assert.match(release, /^ {2}APP_DIR: \.$/m);
    assert.match(release, /tags: \['v\*'\]/);
    assert.match(release, /gh release create "v\$VERSION" release\/\* --draft --verify-tag --title "Demo \$VERSION"/);
    assert.match(release, /LDAI_UPDATE_INFORMATION="gh-releases-zsync\|/);
    assert.doesNotMatch(release, /TAURI_SIGNING_PRIVATE_KEY|createUpdaterArtifacts|latest\.json/, 'no updater without TAURI_UPDATER');
    // The publish job alone may write, and only on a tag.
    assert.match(release, /^permissions:\n {2}contents: read$/m);
    assert.match(release, /publish:[\s\S]*if: github\.ref_type == 'tag'[\s\S]*contents: write/);
  });
  test('TAURI_UPDATER signs the updater files and writes latest.json', () => {
    const release = renderProject(['tauri'], { ...VARS, TAURI_UPDATER: 'true' }).files.get('.github/workflows/release.yml');
    assert.match(release, /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/);
    assert.match(release, /--config '\{"bundle":\{"createUpdaterArtifacts":true\}\}'/);
    assert.match(release, /release\/latest\.json/);
  });
  test('TAURI_DIR moves the paths, and CI installs the libraries for the Rust job', () => {
    const { files } = renderProject(['tauri'], { ...VARS, TAURI_DIR: 'apps/desktop' });
    assert.match(files.get('.github/workflows/release.yml'), /^ {2}APP_DIR: apps\/desktop$/m);
    const { allow } = JSON.parse(files.get('.claude/settings.json')).permissions;
    assert.ok(allow.includes('Edit(apps/desktop/src-tauri/**)'));
    assert.match(files.get('AGENTS.md'), /`pnpm --dir apps\/desktop exec tauri dev`/);
    assert.match(files.get('docs/recipes.md'), /## Desktop releases[\s\S]*`apps\/desktop\/src-tauri\/Cargo\.toml`/);
    const rust = files.get('.github/workflows/ci.yml').match(/^ {2}rust:\n[\s\S]*?\n\n/m)[0];
    assert.match(rust, /xargs -a \.github\/tauri-packages\.txt/);
    assert.match(rust, /key: tauri-apt-/);
    assert.match(rust, /timeout-minutes: 40/);
  });
  test('without tauri the Rust job and the docs stay as they were', () => {
    const { files } = renderProject(['rust'], VARS);
    assert.doesNotMatch(files.get('.github/workflows/ci.yml'), /tauri/);
    assert.match(files.get('.github/workflows/ci.yml'), /^ {2}rust:\n(?: {4}.*\n){2} {4}timeout-minutes: 30$/m);
    assert.doesNotMatch(files.get('docs/recipes.md'), /Desktop releases/);
    assert.ok(!files.has('.github/workflows/release.yml'));
  });
  test('rejects a TAURI_DIR that would break the paths', () => {
    for (const bad of ['apps/desktop/', './apps', '../apps', '/apps']) assert.throws(() => renderProject(['tauri'], { ...VARS, TAURI_DIR: bad }), /TAURI_DIR/, bad);
  });
});

describe('apply-github-settings.sh', () => {
  test('renders to valid bash with the repository and the allowed actions in every combination', () => {
    combinations().forEach((modules, index) => {
      const dir = join(scratch, `settings-script-${index}`);
      init(dir, { modules, vars: VARS, log: quiet });
      const path = join(dir, 'scripts/apply-github-settings.sh');
      const script = readFileSync(path, 'utf8');
      assert.ok(!script.includes('{{'), modules.join(', '));
      assert.match(script, /^R=repos\/o-kangal\/demo$/m);
      const allowed = script.match(/"patterns_allowed":(\[.*?\])\}/);
      assert.ok(allowed, 'selected actions are rendered');
      assert.deepEqual(JSON.parse(allowed[1]), JSON.parse(renderProject(['core', ...modules], VARS).vars.ALLOWED_ACTIONS));
      const syntax = spawnSync('bash', ['-n', path], { encoding: 'utf8' });
      assert.equal(syntax.status, 0, syntax.stderr);
    });
  });
});

describe('init and check', () => {
  test('missing variables are listed together', () => {
    assert.throws(() => renderProject(['cloudflare-pages'], { NAME: 'x' }), (error) => /DESCRIPTION/.test(error.message) && /SITE_URL/.test(error.message));
  });
  test('unknown modules are rejected', () => {
    assert.throws(() => renderProject(['go'], VARS), /Unknown module "go"/);
  });
  test('init writes, keeps existing files, and reruns from the manifest', () => {
    const dir = join(scratch, 'project');
    const first = init(dir, { modules: ['ts'], vars: VARS, settings: false, log: quiet });
    assert.ok(first.created.includes('AGENTS.md'));
    assert.ok(!first.created.includes('.claude/settings.json'));
    writeFileSync(join(dir, 'AGENTS.md'), '# custom\n');
    writeFileSync(join(dir, 'tsconfig.json'), '{}\n');
    const second = init(dir, { log: quiet });
    assert.deepEqual(second.created, ['.claude/settings.json']);
    assert.deepEqual(second.kept.sort(), ['AGENTS.md', 'tsconfig.json']);
    assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), '# custom\n');
    const manifest = JSON.parse(readFileSync(join(dir, '.dev-kit.json'), 'utf8'));
    assert.deepEqual(manifest.modules, ['ts']);
    assert.equal(manifest.vars.NAME, 'Demo');
    assert.equal(manifest.vars.SITE_URL, undefined, 'variables of modules not enabled are not recorded');
    const report = check(dir, { log: quiet });
    assert.deepEqual(report.differs, ['tsconfig.json'], 'project-owned AGENTS.md is not compared');
    assert.ok(report.owned.includes('AGENTS.md'));
    assert.deepEqual(check(dir, { all: true, log: quiet }).differs.sort(), ['AGENTS.md', 'tsconfig.json']);
  });
  test('a filled-in docs/github-settings.md is project-owned', () => {
    const dir = join(scratch, 'settings-doc');
    init(dir, { vars: VARS, log: quiet });
    writeFileSync(join(dir, 'docs/github-settings.md'), `${readFileSync(join(dir, 'docs/github-settings.md'), 'utf8')}\n| Ruleset | applied 2026-01-01 |\n`);
    const report = check(dir, { log: quiet });
    assert.deepEqual(report.differs, []);
    assert.ok(report.owned.includes('docs/github-settings.md'));
    assert.deepEqual(check(dir, { all: true, log: quiet }).differs, ['docs/github-settings.md']);
  });
  test('workflows that differ only in action pins are current', () => {
    const dir = join(scratch, 'pins');
    init(dir, { modules: ['ts'], vars: VARS, log: quiet });
    const path = join(dir, '.github/workflows/codeql.yml');
    const template = readFileSync(path, 'utf8');
    const bumped = template.replace(/(github\/codeql-action\/(?:init|analyze)@)[0-9a-f]{40} # v[\d.]+/g, `$1${'b'.repeat(40)} # v99.0.0`);
    assert.notEqual(bumped, template, 'the template pins codeql-action');
    writeFileSync(path, bumped);
    const lines = [];
    const report = check(dir, { log: (line) => lines.push(line) });
    assert.deepEqual(report.differs, []);
    assert.deepEqual(report.pins, ['.github/workflows/codeql.yml']);
    assert.match(lines.at(-1), /1 differ only in action pins \(--all lists them\)/);
    assert.ok(!lines.some((line) => line.startsWith('pins')), 'not listed without --all');
    const all = [];
    check(dir, { all: true, log: (line) => all.push(line) });
    assert.ok(all.includes('pins     .github/workflows/codeql.yml (only action pins differ)'));
    assert.ok(init(dir, { log: quiet }).same.includes('.github/workflows/codeql.yml'), 'init keeps the newer pins quietly');
    assert.equal(readFileSync(path, 'utf8'), bumped);
    writeFileSync(path, bumped.replace('queries: security-extended', 'queries: security-and-quality'));
    const changed = check(dir, { log: quiet });
    assert.deepEqual(changed.differs, ['.github/workflows/codeql.yml'], 'a real change next to a bumped pin is still reported');
    assert.deepEqual(changed.pins, []);
  });
  test('modules can be added and removed later', () => {
    const dir = join(scratch, 'grow');
    init(dir, { modules: [], vars: VARS, log: quiet });
    const added = init(dir, { modules: ['ts'], log: quiet });
    assert.ok(added.created.includes('tsconfig.json'));
    assert.ok(added.kept.includes('.github/workflows/ci.yml'), 'a shared file that changes is kept for a manual merge');
    assert.deepEqual(JSON.parse(readFileSync(join(dir, '.dev-kit.json'), 'utf8')).modules, ['ts']);
    const removed = init(dir, { remove: ['ts'], log: quiet });
    assert.ok(removed.unmanaged.includes('tsconfig.json'));
    assert.ok(readFileSync(join(dir, 'tsconfig.json'), 'utf8'), 'nothing is deleted');
    assert.deepEqual(JSON.parse(readFileSync(join(dir, '.dev-kit.json'), 'utf8')).modules, []);
    assert.throws(() => init(dir, { remove: ['core'], log: quiet }), /core cannot be removed/);
  });
  test('a site can drop its language module and keep deploying', () => {
    const dir = join(scratch, 'switch');
    init(dir, { modules: ['ts', 'cloudflare-pages'], vars: VARS, log: quiet });
    const result = init(dir, { remove: ['ts'], log: quiet });
    assert.deepEqual(JSON.parse(readFileSync(join(dir, '.dev-kit.json'), 'utf8')).modules, ['cloudflare-pages']);
    assert.ok(result.unmanaged.includes('tsconfig.json'));
  });
  test('dry run writes nothing', () => {
    const dir = join(scratch, 'dry');
    const result = init(dir, { modules: [], vars: VARS, dryRun: true, log: quiet });
    assert.ok(result.created.length > 0);
    assert.throws(() => readFileSync(join(dir, '.dev-kit.json')));
  });
});
