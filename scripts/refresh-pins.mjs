// Keeps the pins Dependabot doesn't see current: the action SHAs inside modules/ and everything in
// pins.json (images, tools, seed packages, vendored files). Needs `gh` and network access.
//
//   node scripts/refresh-pins.mjs           report what is behind
//   node scripts/refresh-pins.mjs --write   also move action pins to the newest release of their major
//   node scripts/refresh-pins.mjs --check   report, and exit 1 when anything is behind (the weekly workflow)
//
// Only action pins are written. Images, packages and vendored files are updated by hand after
// reviewing the release or the upstream diff, then recorded in pins.json. A release younger than a
// day is reported as waiting and never counts as behind, matching the kit's release-age rule.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DAY = 24 * 60 * 60 * 1000;
const ACTION = /uses: ([\w.-]+\/[\w.-]+)((?:\/[\w.-]+)*)@([0-9a-f]{40}) # (v\d+\.\d+\.\d+)/g;
// Pins in the tree that must be listed in pins.json: images by digest, `npx` tools, seed packages,
// version inputs of setup actions, and repositories checked out or installed at a commit.
const SHAPES = [
  /(?:docker\.io|ghcr\.io)\/[\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}/g,
  /(?<=npx --yes )[@\w./-]+@\d+\.\d+\.\d+/g,
  /"[\w.-]+==[^"]+"/g,
  /(?<=^\s*)version: \d+\.\d+\.\d+(?=\s*$)/gm,
  /(?<=^\s*)ref: [0-9a-f]{40} # v?\d+\.\d+\.\d+/gm,
  /"sha": "[0-9a-f]{40}"/g,
];

/** `v1.2.3` or `1.2.3` as numbers; undefined for anything else (pre-releases included). */
export function semver(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? match.slice(1).map(Number) : undefined;
}

/** Whether version `a` is newer than `b`. */
export function newer(a, b) {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

function filesUnder(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

/** SHA-256 over a directory's files (relative path and content), independent of file order and times. */
export function treeHash(dir) {
  const hash = createHash('sha256');
  for (const path of filesUnder(dir).map((file) => relative(dir, file)).sort()) {
    hash.update(`${path}\0${createHash('sha256').update(readFileSync(join(dir, path))).digest('hex')}\n`);
  }
  return hash.digest('hex');
}

export function loadPins(root = ROOT) {
  return JSON.parse(readFileSync(join(root, 'pins.json'), 'utf8'));
}

const pinText = (pin) => pin.text.replaceAll('{name}', pin.name).replaceAll('{version}', pin.version).replaceAll('{digest}', pin.digest ?? '');

/**
 * Offline consistency of pins.json with the tree: every pin is where it says, every pin in the
 * tree's templates and workflows is listed, and vendored files match their checksum.
 */
export function inventoryProblems(root = ROOT, pins = loadPins(root)) {
  const problems = [];
  const listed = new Set();
  for (const pin of pins.pins) {
    if (!semver(pin.version)) problems.push(`${pin.name}: version ${pin.version} is not x.y.z`);
    for (const file of pin.files) {
      listed.add(`${file}\0${pinText(pin)}`);
      let content = '';
      try {
        content = readFileSync(join(root, file), 'utf8');
      } catch {
        problems.push(`${pin.name}: ${file} does not exist`);
        continue;
      }
      if (!content.includes(pinText(pin))) problems.push(`${pin.name}: ${file} does not contain ${pinText(pin)}`);
    }
  }
  const scanned = ['.github', 'modules', 'marketplace', 'skills'].filter((dir) => existsSync(join(root, dir))).flatMap((dir) => filesUnder(join(root, dir)));
  for (const path of scanned) {
    const file = relative(root, path);
    const content = readFileSync(path, 'utf8');
    for (const shape of SHAPES) {
      for (const [text] of content.matchAll(shape)) {
        if (!listed.has(`${file}\0${text}`)) problems.push(`${file}: ${text} is not listed in pins.json`);
      }
    }
  }
  for (const vendored of pins.vendored) {
    const actual = treeHash(join(root, vendored.path));
    if (actual !== vendored.sha256) problems.push(`${vendored.path}: checksum ${actual} differs from pins.json; vendored files are changed only by taking a reviewed upstream commit`);
  }
  return problems;
}

const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8' }).trim();

async function getJson(url) {
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

/** Stable releases of a pin's source, as { version, date }; GitHub sources give their newest 100. */
async function releases(source) {
  const [kind, name] = [source.slice(0, source.indexOf(':')), source.slice(source.indexOf(':') + 1)];
  let list;
  if (kind === 'npm') {
    const data = await getJson(`https://registry.npmjs.org/${name}`);
    list = Object.entries(data.time).map(([version, date]) => ({ version, date }));
  } else if (kind === 'pypi') {
    const data = await getJson(`https://pypi.org/pypi/${name}/json`);
    list = Object.entries(data.releases)
      .filter(([, files]) => files.length && !files.every((file) => file.yanked))
      .map(([version, files]) => ({ version, date: files[0].upload_time_iso_8601 }));
  } else if (kind === 'github') {
    list = gh(`repos/${name}/releases?per_page=100`, '--jq', '.[] | select(.draft or .prerelease | not) | .tag_name + " " + .published_at')
      .split('\n')
      .filter(Boolean)
      .map((line) => ({ version: line.split(' ')[0], date: line.split(' ')[1] }));
  } else {
    throw new Error(`unknown source ${source}`);
  }
  return list.filter(({ version }) => semver(version));
}

/**
 * Of the releases newer than `pinned`, the newest that is at least a day old (`ripe`) and the
 * newest of all when that one is younger (`waiting`).
 */
export function pick(list, pinned, now) {
  const candidates = list.filter(({ version }) => newer(version, pinned)).sort((a, b) => (newer(a.version, b.version) ? -1 : 1));
  const ripe = candidates.find(({ date }) => !young(date, now));
  const waiting = candidates[0] && candidates[0] !== ripe ? candidates[0] : undefined;
  return { ripe, waiting };
}

/** Release date of an action tag: its GitHub release, else the tagged commit. */
function tagDate(repo, tag) {
  try {
    return gh(`repos/${repo}/releases/tags/${tag}`, '--jq', '.published_at');
  } catch {
    return gh(`repos/${repo}/commits/${tag}`, '--jq', '.commit.committer.date');
  }
}

const young = (date, now) => !date || now - Date.parse(date) < DAY;

/** Action pins in modules/: newer releases of the same major (written with `write`) and new majors. */
function checkActions(report, write, now) {
  const tags = new Map();
  const releases = (repo) => {
    if (!tags.has(repo)) tags.set(repo, gh('--paginate', `repos/${repo}/tags`, '--jq', '.[].name').split('\n').filter((tag) => semver(tag)));
    return tags.get(repo);
  };
  const best = (list) => list.reduce((a, b) => (!a || newer(b, a) ? b : a), undefined);
  for (const path of filesUnder(join(ROOT, 'modules')).filter((file) => file.endsWith('.yml'))) {
    const file = relative(ROOT, path);
    const text = readFileSync(path, 'utf8');
    const updated = text.replace(ACTION, (match, repo, sub, sha, tag) => {
      const all = releases(repo);
      const major = semver(tag)[0];
      const newest = best(all);
      if (newest && semver(newest)[0] > major) report('behind', `${repo}: new major ${newest} (pinned ${tag}) in ${file}; review its changes and update by hand`);
      // Dates are looked up newest first and only until one is old enough.
      const candidates = all.filter((candidate) => semver(candidate)[0] === major && newer(candidate, tag)).sort((a, b) => (newer(a, b) ? -1 : 1));
      const dated = [];
      for (const version of candidates) {
        dated.push({ version, date: tagDate(repo, version) });
        if (!young(dated.at(-1).date, now)) break;
      }
      const { ripe, waiting } = pick(dated, tag, now);
      if (waiting) report('waiting', `${repo}${sub} ${waiting.version} (pinned ${tag}) in ${file} is younger than a day`);
      if (!ripe) return match;
      report('behind', `${repo}${sub} ${tag} -> ${ripe.version} in ${file}${write ? ' (written)' : ''}`);
      return `uses: ${repo}${sub}@${gh(`repos/${repo}/commits/${ripe.version}`, '--jq', '.sha')} # ${ripe.version}`;
    });
    if (write && updated !== text) writeFileSync(path, updated);
  }
}

async function checkPins(report, now) {
  const pins = loadPins();
  for (const pin of pins.pins) {
    const { ripe, waiting } = pick(await releases(pin.source), pin.version, now);
    if (waiting) report('waiting', `${pin.name} ${waiting.version} (pinned ${pin.version}) is younger than a day`);
    if (ripe) report('behind', `${pin.name} ${pin.version} -> ${ripe.version} (${pin.source}) in ${pin.files.join(', ')}${pin.digest?.startsWith('sha256:') ? '; take the index digest from `docker buildx imagetools inspect`' : pin.digest ? `; take ${pin.update ?? "the release tag's commit"}` : ''}`);
  }
  for (const vendored of pins.vendored) {
    const head = gh(`repos/${vendored.repo}/commits?path=${encodeURIComponent(vendored.upstreamPath)}&per_page=1`, '--jq', '.[0].sha');
    if (head !== vendored.commit) {
      report('behind', `${vendored.path}: ${vendored.repo} changed ${vendored.upstreamPath} (pinned ${vendored.commit.slice(0, 12)}, now ${head.slice(0, 12)}); review https://github.com/${vendored.repo}/compare/${vendored.commit}...${head}`);
    }
  }
}

async function main(argv) {
  const write = argv.includes('--write');
  const strict = argv.includes('--check');
  const now = Date.now();
  const found = { behind: [], waiting: [] };
  const report = (kind, line) => {
    found[kind].push(line);
    console.log(`${kind.padEnd(8)} ${line}`);
  };
  for (const problem of inventoryProblems()) report('behind', `inventory: ${problem}`);
  checkActions(report, write, now);
  await checkPins(report, now);
  console.log(`${found.behind.length} behind, ${found.waiting.length} waiting (younger than a day).${found.behind.length && !write ? ' Action pins move with --write; the rest by hand, recorded in pins.json.' : ''}`);
  if (strict && found.behind.length) process.exitCode = 1;
}

// Run as a command, not when imported by the tests.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  await main(process.argv.slice(2));
}
