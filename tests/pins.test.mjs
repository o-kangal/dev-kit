// `node --test`: pins.json matches the tree, and the drift check's offline rules.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { inventoryProblems, newer, pick, semver, treeHash } from '../scripts/refresh-pins.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'dev-kit-pins-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

function tree(name, files) {
  const root = join(scratch, name);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  mkdirSync(join(root, '.github'), { recursive: true });
  mkdirSync(join(root, 'modules'), { recursive: true });
  return root;
}

const IMAGE = 'docker.io/example/tool:v1.2.3@sha256:' + 'a'.repeat(64);
const GHCR = 'ghcr.io/example/audit:1.0.0@sha256:' + 'c'.repeat(64);
const imagePin = { name: 'docker.io/example/tool', version: 'v1.2.3', digest: `sha256:${'a'.repeat(64)}`, source: 'github:example/tool', text: '{name}:{version}@{digest}', files: ['.github/workflows/ci.yml'] };

describe('pins.json', () => {
  test('lists every pin in the kit, each where it says', () => {
    assert.deepEqual(inventoryProblems(), []);
  });
  test('reports a pin in the tree that is not listed', () => {
    const root = tree('unlisted', {
      '.github/workflows/ci.yml': `run: docker run ${IMAGE}\n`,
      '.github/workflows/audit.yml': `run: docker run ${GHCR}\n`,
      'modules/x/files/deploy.yml': 'run: npx --yes wrangler@4.1.0 deploy\n      version: 0.1.2\n',
      'modules/x/files/pyproject.toml.template': 'dev = ["pytest==9.2.0"]\n',
      '.github/workflows/scan.yml': `          ref: ${'d'.repeat(40)} # v2.1.0\n`,
      'marketplace/.claude-plugin/marketplace.json': `{ "source": { "sha": "${'e'.repeat(40)}" } }\n`,
      'skills/x/SKILL.md': `Run \`docker run --rm ${IMAGE}\`.\n`,
    });
    const problems = inventoryProblems(root, { pins: [], vendored: [] });
    for (const text of [IMAGE, GHCR, 'wrangler@4.1.0', 'version: 0.1.2', '"pytest==9.2.0"', `ref: ${'d'.repeat(40)} # v2.1.0`, `"sha": "${'e'.repeat(40)}"`]) {
      assert.ok(problems.some((problem) => problem.includes(`${text} is not listed`)), `${text} was not reported`);
    }
    assert.ok(problems.some((problem) => problem.startsWith('skills/x/SKILL.md:')), 'a pin in a kit skill was not reported');
  });
  test('reports a listed pin missing from its file, and accepts one that is there', () => {
    const root = tree('listed', { '.github/workflows/ci.yml': `run: docker run ${IMAGE}\n` });
    assert.deepEqual(inventoryProblems(root, { pins: [imagePin], vendored: [] }), []);
    const moved = { ...imagePin, version: 'v1.2.4' };
    assert.ok(inventoryProblems(root, { pins: [moved], vendored: [] }).some((problem) => problem.includes('does not contain')));
  });
  test('reports vendored files that differ from their checksum', () => {
    const root = tree('vendored', { 'modules/x/files/skill/SKILL.md': 'one\n', 'modules/x/files/skill/ref/a.md': 'two\n' });
    const path = 'modules/x/files/skill';
    const entry = { path, repo: 'example/skills', upstreamPath: 'skill', commit: 'b'.repeat(40), license: 'MIT', sha256: treeHash(join(root, path)) };
    assert.deepEqual(inventoryProblems(root, { pins: [], vendored: [entry] }), []);
    writeFileSync(join(root, path, 'SKILL.md'), 'changed\n');
    assert.ok(inventoryProblems(root, { pins: [], vendored: [entry] }).some((problem) => problem.includes('checksum')));
  });
});

describe('drift rules', () => {
  test('versions are x.y.z with an optional v; pre-releases are not versions', () => {
    assert.deepEqual(semver('v8.30.1'), [8, 30, 1]);
    assert.deepEqual(semver('0.13.10'), [0, 13, 10]);
    assert.equal(semver('1.0.0rc1'), undefined);
    assert.equal(semver('2.0.0-beta.1'), undefined);
    assert.ok(newer('0.13.10', '0.13.9') && !newer('0.13.9', '0.13.10') && !newer('v1.0.0', '1.0.0'));
  });
  test('takes the newest release that is a day old and reports a younger one as waiting', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const list = [
      { version: '0.13.9', date: '2026-11-17T00:00:00Z' },
      { version: '0.13.10', date: '2026-11-24T00:00:00Z' },
      { version: '0.13.11', date: '2026-11-30T00:00:00Z' },
      { version: '0.13.12', date: '2026-12-02T06:00:00Z' },
    ];
    assert.deepEqual(pick(list, '0.13.10', now), { ripe: list[2], waiting: list[3] });
    assert.deepEqual(pick(list, '0.13.11', now), { ripe: undefined, waiting: list[3] });
    assert.deepEqual(pick(list, '0.13.12', now), { ripe: undefined, waiting: undefined });
    assert.deepEqual(pick(list.slice(0, 3), '0.13.9', now), { ripe: list[2], waiting: undefined });
  });
  test('the vendored checksum ignores file order and times but not content or names', () => {
    const a = tree('hash-a', { 'd/x.md': '1', 'd/y/z.md': '2' });
    const b = tree('hash-b', { 'd/y/z.md': '2', 'd/x.md': '1' });
    const c = tree('hash-c', { 'd/x.md': '1', 'd/y/w.md': '2' });
    assert.equal(treeHash(join(a, 'd')), treeHash(join(b, 'd')));
    assert.notEqual(treeHash(join(a, 'd')), treeHash(join(c, 'd')));
  });
});
