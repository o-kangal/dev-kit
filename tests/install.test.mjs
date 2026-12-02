// `node --test`: install.sh against a scratch CLAUDE_CONFIG_DIR, never the real ~/.claude.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { KIT } from '../bin/dev-kit.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'dev-kit-install-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** The environment without a graphical session, so no test can open a real terminal window. */
function baseEnv() {
  const env = { ...process.env, NO_COLOR: '1' };
  delete env.DISPLAY;
  delete env.WAYLAND_DISPLAY;
  return env;
}

/** Runs install.sh with stdin not a terminal, as CI and Claude's `!` commands do. */
function install(dir, ...args) {
  const { status, stdout } = spawnSync('bash', [join(KIT, 'install.sh'), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...baseEnv(), CLAUDE_CONFIG_DIR: dir },
  });
  return { status, stdout };
}

const fresh = (name) => {
  const dir = join(scratch, name);
  mkdirSync(dir);
  return dir;
};

test('--dry-run explains the plan and changes nothing', () => {
  const dir = fresh('dry');
  const { status, stdout } = install(dir, '--dry-run');
  assert.equal(status, 0);
  assert.match(stdout, /What this kit is/);
  assert.match(stdout, /2 change\(s\) planned/);
  assert.deepEqual(readdirSync(dir), []);
});

test('without a terminal it refuses to apply unless --yes is given', () => {
  const dir = fresh('notty');
  const { status, stdout } = install(dir);
  assert.equal(status, 1);
  assert.match(stdout, /No terminal to answer in/);
  assert.deepEqual(readdirSync(dir), []);
});

test('--yes links both, moves an existing file aside, and a rerun changes nothing', () => {
  const dir = fresh('yes');
  writeFileSync(join(dir, 'CLAUDE.md'), 'old\n');
  assert.equal(install(dir, '--yes').status, 0);
  assert.equal(readlinkSync(join(dir, 'skills', 'dev-kit')), join(KIT, 'skills', 'dev-kit'));
  assert.equal(readlinkSync(join(dir, 'CLAUDE.md')), join(KIT, 'global', 'CLAUDE.md'));
  const backup = readdirSync(dir).find((name) => name.startsWith('CLAUDE.md.bak-'));
  assert.equal(readFileSync(join(dir, backup), 'utf8'), 'old\n');
  assert.match(install(dir, '--yes').stdout, /Nothing to change/);
});

test('--uninstall removes only its own links and keeps backups', () => {
  const dir = fresh('uninstall');
  writeFileSync(join(dir, 'CLAUDE.md'), 'old\n');
  install(dir, '--yes');
  assert.equal(install(dir, '--uninstall', '--yes').status, 0);
  assert.ok(!existsSync(join(dir, 'CLAUDE.md')));
  assert.ok(!existsSync(join(dir, 'skills', 'dev-kit')));
  assert.ok(readdirSync(dir).some((name) => name.startsWith('CLAUDE.md.bak-')));
  // A file the kit didn't make is never removed.
  writeFileSync(join(dir, 'CLAUDE.md'), 'mine\n');
  install(dir, '--uninstall', '--yes');
  assert.ok(lstatSync(join(dir, 'CLAUDE.md')).isFile());
});

test('links from an earlier install are updated without a backup', () => {
  const dir = fresh('stale');
  // Another copy of the kit, and a kit that was moved away (its links are now broken).
  const other = join(scratch, 'other-kit');
  mkdirSync(join(other, 'bin'), { recursive: true });
  mkdirSync(join(other, 'skills', 'dev-kit'), { recursive: true });
  writeFileSync(join(other, 'bin', 'dev-kit.mjs'), '');
  mkdirSync(join(dir, 'skills'));
  symlinkSync(join(other, 'skills', 'dev-kit'), join(dir, 'skills', 'dev-kit'));
  symlinkSync(join(scratch, 'moved-kit', 'global', 'CLAUDE.md'), join(dir, 'CLAUDE.md'));
  const plan = install(dir, '--dry-run').stdout;
  assert.match(plan, /update.*another copy of the kit/);
  assert.match(plan, /update.*a kit that is no longer there/);
  assert.equal(install(dir, '--yes').status, 0);
  assert.equal(readlinkSync(join(dir, 'skills', 'dev-kit')), join(KIT, 'skills', 'dev-kit'));
  assert.equal(readlinkSync(join(dir, 'CLAUDE.md')), join(KIT, 'global', 'CLAUDE.md'));
  assert.deepEqual(readdirSync(dir).filter((name) => name.includes('.bak-')), []);
  assert.deepEqual(readdirSync(join(dir, 'skills')), ['dev-kit']);
});

test('your own link is moved aside like a file', () => {
  const dir = fresh('own-link');
  writeFileSync(join(scratch, 'my-prefs.md'), 'mine\n');
  symlinkSync(join(scratch, 'my-prefs.md'), join(dir, 'CLAUDE.md'));
  assert.match(install(dir, '--dry-run').stdout, /something is already there/);
  install(dir, '--yes');
  const backup = readdirSync(dir).find((name) => name.startsWith('CLAUDE.md.bak-'));
  assert.equal(readlinkSync(join(dir, backup)), join(scratch, 'my-prefs.md'));
});

test('unknown options are rejected', () => {
  assert.equal(install(fresh('bad'), '--force').status, 2);
});

test('--wait waits for Enter at the end, on failure too, and keeps the exit status', () => {
  const dry = install(fresh('wait-ok'), '--wait', '--dry-run');
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /Press Enter to close this window/);
  const refused = install(fresh('wait-fail'), '--wait');
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /No terminal to answer in[\s\S]*Press Enter/);
});

// Started from a file manager: a graphical session, stdin and stdout on /dev/null, and no
// controlling terminal (setsid starts a new session without one).
const which = (name) => spawnSync('bash', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();
const bash = which('bash');
const setsid = which('setsid');

/** A directory of commands: fakes that record their arguments, and links to real tools. */
function bin(name, { fakes = [], links = [] }) {
  const dir = join(scratch, name);
  mkdirSync(dir);
  for (const fake of fakes) {
    writeFileSync(join(dir, fake), `#!${bash}\nprintf '%s\\n' "$@" > "${join(dir, `${fake}.args`)}"\n`);
    chmodSync(join(dir, fake), 0o755);
  }
  for (const link of links) symlinkSync(which(link), join(dir, link));
  return dir;
}

function launchFromFileManager(dir, path, stdout = 'ignore', ...args) {
  return spawnSync(setsid, ['-w', bash, join(KIT, 'install.sh'), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', stdout, 'pipe'],
    env: { ...outsideCI(), CLAUDE_CONFIG_DIR: dir, WAYLAND_DISPLAY: 'wayland-test', PATH: path },
  });
}

/** The file manager's environment: neither CI nor Claude Code, whichever runs these tests. */
function outsideCI() {
  const env = baseEnv();
  delete env.CI;
  delete env.CLAUDECODE;
  return env;
}

test('started from a file manager it reopens itself in a terminal with --wait', () => {
  const dir = fresh('gui');
  const path = bin('bin-gui', { fakes: ['ptyxis', 'gnome-terminal'] });
  const { status } = launchFromFileManager(dir, `${path}:${process.env.PATH}`, 'ignore', '--dry-run');
  assert.equal(status, 0);
  // The first emulator in the list wins; the environment travels in the command.
  assert.ok(!existsSync(join(path, 'gnome-terminal.args')));
  assert.deepEqual(readFileSync(join(path, 'ptyxis.args'), 'utf8').trim().split('\n'), [
    '--new-window', '--', 'env', `CLAUDE_CONFIG_DIR=${dir}`, 'NO_COLOR=1',
    'bash', join(KIT, 'install.sh'), '--wait', '--dry-run',
  ]);
  assert.deepEqual(readdirSync(dir), []);
});

test('under CI or Claude Code, or with output read from a file, it never opens a terminal', () => {
  const path = bin('bin-watched', { fakes: ['ptyxis'] });
  const PATH = `${path}:${process.env.PATH}`;
  for (const extra of [{ CI: 'true' }, { CLAUDECODE: '1' }]) {
    const { status, stdout } = spawnSync(setsid, ['-w', bash, join(KIT, 'install.sh')], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...outsideCI(), ...extra, CLAUDE_CONFIG_DIR: fresh(`watched-${Object.keys(extra)[0]}`), WAYLAND_DISPLAY: 'wayland-test', PATH },
    });
    assert.equal(status, 1);
    assert.match(stdout, /No terminal to answer in/);
  }
  // Output redirected to a file, as Claude's `!` commands do.
  const log = join(scratch, 'watched.log');
  const { status } = spawnSync(bash, ['-c', `"${setsid}" -w "${bash}" "${join(KIT, 'install.sh')}" > "${log}"`], {
    stdio: 'ignore',
    env: { ...outsideCI(), CLAUDE_CONFIG_DIR: fresh('watched-file'), WAYLAND_DISPLAY: 'wayland-test', PATH },
  });
  assert.equal(status, 1);
  assert.match(readFileSync(log, 'utf8'), /No terminal to answer in/);
  assert.ok(!existsSync(join(path, 'ptyxis.args')));
});

test('without a terminal emulator it says so in a desktop notification', () => {
  const dir = fresh('no-emulator');
  // Only what the script needs before giving up: no terminal emulator anywhere on PATH.
  const path = bin('bin-none', { fakes: ['notify-send'], links: ['cat', 'dirname'] });
  const { status, stderr } = launchFromFileManager(dir, path);
  assert.equal(status, 1);
  assert.match(stderr, /No terminal emulator found/);
  const [title, message] = readFileSync(join(path, 'notify-send.args'), 'utf8').trim().split('\n');
  assert.equal(title, 'dev-kit installer');
  assert.match(message, /Open a terminal and run: .*install\.sh/);
  assert.deepEqual(readdirSync(dir), []);
});

// A file manager that opens the script in a terminal itself: the script owns the terminal session,
// so the window closes when it exits. A pseudo-terminal from Python's pty module stands in for it.
const ptyRun = `
import os, pty, sys
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[1], sys.argv[1:])
os.write(fd, b"\\n")
out = b""
while True:
    try:
        chunk = os.read(fd, 4096)
    except OSError:
        break
    if not chunk:
        break
    out += chunk
_, status = os.waitpid(pid, 0)
sys.stdout.write(out.decode())
sys.exit(os.waitstatus_to_exitcode(status))
`;
const python = which('python3');

test('in a terminal the file manager opened for it, it waits for Enter; from a shell it does not', { skip: !python && 'python3 is missing' }, () => {
  const run = (name, ...command) =>
    spawnSync(python, ['-I', '-c', ptyRun, ...command], {
      encoding: 'utf8',
      env: { ...outsideCI(), CLAUDE_CONFIG_DIR: fresh(name) },
    });
  const direct = run('pty-direct', bash, join(KIT, 'install.sh'), '--dry-run');
  assert.equal(direct.status, 0);
  assert.match(direct.stdout, /2 change\(s\) planned[\s\S]*Press Enter to close this window/);
  const fromShell = run('pty-shell', bash, '-c', `"${bash}" "${join(KIT, 'install.sh')}" --dry-run; true`);
  assert.equal(fromShell.status, 0);
  assert.match(fromShell.stdout, /2 change\(s\) planned/);
  assert.doesNotMatch(fromShell.stdout, /Press Enter/);
});

// CC Safety Net: a fake `claude` that keeps its state in the scratch config and logs every call,
// and a fake plugin whose hook denies `git reset --hard` (or allows it, with FAKE_HOOK=allow).
const FAKE_CLAUDE = String.raw`#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const dir = process.env.CLAUDE_CONFIG_DIR, state = path.join(dir, 'fake-claude.json');
const s = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : { marketplaces: {}, plugins: {} };
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, 'claude.log'), args.join(' ') + '\n');
const sha = () => /"sha": "([0-9a-f]{40})"/.exec(fs.readFileSync(path.join(s.marketplaces['dev-kit'], '.claude-plugin/marketplace.json'), 'utf8'))[1];
const put = (id) => {
  const installPath = path.join(dir, 'plugins/cache', id.split('@')[1], id.split('@')[0], 'x');
  fs.mkdirSync(path.join(installPath, 'dist/bin'), { recursive: true });
  fs.writeFileSync(path.join(installPath, 'dist/bin/cc-safety-net.js'), 'process.stdout.write(process.env.FAKE_HOOK === "allow" ? "" : JSON.stringify({hookSpecificOutput:{permissionDecision:"deny"}}));');
  s.plugins[id] = { sha: sha(), installPath, enabled: true };
};
const cmd = args.join(' ');
if (cmd === 'plugin marketplace list --json') console.log(JSON.stringify(Object.entries(s.marketplaces).map(([name, p]) => ({ name, path: p }))));
else if (cmd === 'plugin list --json') console.log(JSON.stringify(Object.entries(s.plugins).map(([id, p]) => ({ id, enabled: p.enabled }))));
else if (args[1] === 'marketplace' && args[2] === 'add') s.marketplaces['dev-kit'] = args[3];
else if (args[1] === 'marketplace' && args[2] === 'remove') delete s.marketplaces[args[3]];
else if (args[1] === 'install' || args[1] === 'update') put(args[2]);
else if (args[1] === 'uninstall') delete s.plugins[args[2]];
fs.writeFileSync(state, JSON.stringify(s));
const installed = { version: 2, plugins: Object.fromEntries(Object.entries(s.plugins).map(([id, p]) => [id, [{ gitCommitSha: p.sha, installPath: p.installPath }]])) };
fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
fs.writeFileSync(path.join(dir, 'plugins/installed_plugins.json'), JSON.stringify(installed));
`;
const fakeBin = join(scratch, 'fake-bin');
mkdirSync(fakeBin);
writeFileSync(join(fakeBin, 'claude'), FAKE_CLAUDE);
chmodSync(join(fakeBin, 'claude'), 0o755);
// PATH without any real `claude`, so neither this machine's nor a future runner's is ever called.
const pathWithoutClaude = process.env.PATH.split(':').filter((dir) => !existsSync(join(dir, 'claude'))).join(':');
const PINNED = /"sha": "([0-9a-f]{40})"/.exec(readFileSync(join(KIT, 'marketplace', '.claude-plugin', 'marketplace.json'), 'utf8'))[1];

function installWith(dir, { claude = true, env = {} } = {}, ...args) {
  const { status, stdout } = spawnSync('bash', [join(KIT, 'install.sh'), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...baseEnv(), CLAUDE_CONFIG_DIR: dir, PATH: claude ? `${fakeBin}:${pathWithoutClaude}` : pathWithoutClaude, ...env },
  });
  return { status, stdout };
}
/** Changes what the fake claude reports as installed: `sha` for a plugin id, or a copy of the kit's under another id. */
function setInstalled(dir, id, sha) {
  const state = JSON.parse(readFileSync(join(dir, 'fake-claude.json'), 'utf8'));
  state.plugins[id] = { ...state.plugins['cc-safety-net@dev-kit'], ...(sha && { sha }) };
  writeFileSync(join(dir, 'fake-claude.json'), JSON.stringify(state));
  const installed = Object.fromEntries(Object.entries(state.plugins).map(([key, p]) => [key, [{ gitCommitSha: p.sha, installPath: p.installPath }]]));
  writeFileSync(join(dir, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: installed }));
}
const calls = (dir) => (existsSync(join(dir, 'claude.log')) ? readFileSync(join(dir, 'claude.log'), 'utf8') : '');

test('CC Safety Net is skipped without claude, and never installed without being asked', () => {
  const none = fresh('sn-no-claude');
  assert.match(installWith(none, { claude: false }, '--dry-run').stdout, /skipped: needs claude and node on PATH/);
  const dir = fresh('sn-not-asked');
  const { status, stdout } = installWith(dir, {}, '--yes');
  assert.equal(status, 0);
  assert.match(stdout, /not installed now; to install it later: .*install\.sh --safety-net/);
  assert.doesNotMatch(calls(dir), /install|marketplace add/);
});

test('--safety-net installs the pinned plugin from the kit, checks it, and a rerun changes nothing', () => {
  const dir = fresh('sn-install');
  const { status, stdout } = installWith(dir, {}, '--yes', '--safety-net');
  assert.equal(status, 0, stdout);
  assert.match(stdout, /CC Safety Net v\d+\.\d+\.\d+ installed from [0-9a-f]{12}; self-test: git reset --hard is blocked/);
  assert.match(calls(dir), new RegExp(`plugin marketplace add ${join(KIT, 'marketplace')}\\nplugin install cc-safety-net@dev-kit\\n`));
  const rerun = installWith(dir, {}, '--yes', '--safety-net');
  assert.match(rerun.stdout, /installed, v[\d.]+; self-test: git reset --hard is blocked/);
  assert.match(rerun.stdout, /Nothing to change/);
});

test('an install at another commit is updated when the pin moves', () => {
  const dir = fresh('sn-outdated');
  installWith(dir, {}, '--yes', '--safety-net');
  setInstalled(dir, 'cc-safety-net@dev-kit', 'f'.repeat(40));
  assert.match(installWith(dir, {}, '--dry-run').stdout, /update to v[\d.]+ \(the kit's pin moved\)/);
  const { status } = installWith(dir, {}, '--yes', '--safety-net');
  assert.equal(status, 0);
  assert.match(calls(dir), /plugin marketplace update dev-kit\nplugin update cc-safety-net@dev-kit\n/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'plugins', 'installed_plugins.json'), 'utf8')).plugins['cc-safety-net@dev-kit'][0].gitCommitSha, PINNED);
});

test('a hook that does not block fails the install', () => {
  const dir = fresh('sn-broken');
  const { status, stdout } = installWith(dir, { env: { FAKE_HOOK: 'allow' } }, '--yes', '--safety-net');
  assert.equal(status, 1);
  assert.match(stdout, /self-test failed: git reset --hard was not blocked/);
});

test('--uninstall removes the plugin and the marketplace it added, and warns about the official copy', () => {
  const dir = fresh('sn-uninstall');
  installWith(dir, {}, '--yes', '--safety-net');
  setInstalled(dir, 'cc-safety-net@cc-marketplace');
  assert.match(installWith(dir, {}, '--dry-run').stdout, /cc-safety-net@cc-marketplace \(the official, unpinned copy\) is installed too/);
  const { status, stdout } = installWith(dir, {}, '--uninstall', '--yes');
  assert.equal(status, 0);
  assert.match(stdout, /removed the cc-safety-net@dev-kit plugin\n.*removed the dev-kit marketplace/);
  assert.match(calls(dir), /plugin uninstall cc-safety-net@dev-kit\nplugin marketplace remove dev-kit\n/);
});
