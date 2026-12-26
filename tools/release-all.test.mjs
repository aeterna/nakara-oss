// SPDX-License-Identifier: MIT
// Runs a copy of tools/release-all.sh in a temp git repo against a fake gh. Nothing reaches GitHub.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const SCRIPT = path.join(import.meta.dirname, 'release-all.sh');
const TAGS = { core: 'aeterna_core@1.0.0', gate: 'aeterna_gate@1.0.0', pulse: 'aeterna_pulse@1.0.0', devkit: 'fivem-devkit@1.0.0',
  '-': 'nakara-tickets@1.0.0', 'starter-kit': 'aeterna-starter-kit@1.0.0' };

// State file: releases {tag: sha}; fail {call: times left}; log of writes.
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const s = JSON.parse(fs.readFileSync(process.env.STATE, 'utf8'));
const a = process.argv.slice(2), url = a.find((x) => x.startsWith('repos/')) || '';
const post = a.includes('POST');
const call = a[0] !== 'api' ? a.slice(0, 2).join(' ') : post ? 'approve' : url.includes('pending') ? 'pending' : 'commit';
const done = (out, code = 0, err = '') => {
  fs.writeFileSync(process.env.STATE, JSON.stringify(s));
  process.stdout.write(out); process.stderr.write(err); process.exit(code);
};
const failing = s.fail[call] > 0 && s.fail[call]--;
if (call === 'workflow run') {
  const pkg = a[2] === 'pages.yml' ? 'pages' : (a.find((x) => x.startsWith('package=')) || '=-').split('=')[1];
  s.log.push('run ' + pkg); s.pkg = pkg; s.gate = true;
} else if (call === 'approve') {
  s.log.push('approve ' + s.pkg);
  if (!failing || s.lostReply) { s.gate = false; s.releases[s.tags[s.pkg]] = s.head; }
}
if (failing || (s.failCommitAfterApprove && call === 'commit' && s.log.length)) done('', 1, 'error connecting to api.github.com\\n');
if (call === 'release view') done('', s.releases[a[2]] ? 0 : 1, s.releases[a[2]] ? '' : 'release not found\\n');
if (call === 'commit') { const ref = decodeURIComponent(url.split('/commits/')[1]); done(ref === 'main' ? s.head : s.releases[ref] || ''); }
if (call === 'pending') done(s.gate ? '7' : '');
if (call === 'run list') done(a.includes('--created') ? '1' : s.unfinished || '');
if (call === 'run view') done(a.includes('headSha') ? s.runSha ?? s.head : 'in_progress ');
if (call === 'run watch') fs.readFileSync(0); // a command in the loop that reads stdin must not eat the plan
done('');
`;

function setup(t, { changed } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'release-all-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo');
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
  put('bin/gh', FAKE_GH);
  for (const c of ['curl', 'npm']) put(`bin/${c}`, '#!/bin/sh\nexit 0\n');
  for (const c of ['gh', 'curl', 'npm']) chmodSync(path.join(dir, 'bin', c), 0o755);
  put('repo/.github/scripts/oss-manifest.mjs', `export const resourcePackages = () => ['core', 'gate', 'pulse'].map((p) => ({ pkg: p, dir: p, ossPath: 'packages/' + p + '/oss.json' }));
export const fxVersion = () => ({ version: '1.0.0' });\n`);
  for (const p of ['core', 'gate', 'pulse']) put(`repo/packages/${p}/oss.json`, `{"resource":"aeterna_${p}"}`);
  put('repo/packages/devkit/package.json', '{"version":"1.0.0"}');
  put('repo/tickets/apps/server/package.json', '{"version":"1.0.0"}');
  put('repo/kits/starter/resources.cfg', 'ensure aeterna_core\n');
  put('repo/kits/starter/CHANGELOG.md', '## 1.0.0\n');
  for (const f of ['qbox', 'esx']) put(`repo/recipes/${f}/recipe.yaml`, '');
  mkdirSync(path.join(repo, 'tools'));
  copyFileSync(SCRIPT, path.join(repo, 'tools', 'release-all.sh'));
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git('add', '-A'); git('commit', '-qm', 'old');
  const old = git('rev-parse', 'HEAD');
  put(changed ? `repo/${changed}` : 'repo/unrelated.txt', 'new\n');
  git('add', '-A'); git('commit', '-qm', 'new');
  execFileSync('git', ['clone', '-q', '--bare', repo, path.join(dir, 'origin.git')]);
  git('remote', 'add', 'origin', path.join(dir, 'origin.git'));
  const state = { head: git('rev-parse', 'HEAD'), releases: {}, fail: {}, log: [], tags: TAGS };
  const run = (patch = {}, ...args) => {
    put('state.json', JSON.stringify(Object.assign(state, patch)));
    const r = spawnSync('/bin/bash', ['tools/release-all.sh', ...args], { cwd: repo, input: state.input ?? 'y\n', encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`, STATE: path.join(dir, 'state.json'), RELEASE_SLEEP: '0' } });
    return { code: r.status, out: r.stdout + r.stderr, log: JSON.parse(readFileSync(path.join(dir, 'state.json'), 'utf8')).log };
  };
  return { run, old };
}
const count = (log, entry) => log.filter((l) => l === entry).length;

test('releases everything, then starts the site build once', (t) => {
  const r = setup(t).run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /6 released · 0 already there · 0 not done/);
  assert.equal(count(r.log, 'run pages'), 1);
});

test('a kit package released from another commit stops the script', (t) => {
  const { run, old } = setup(t);
  const r = run({ releases: { [TAGS.core]: old } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /aeterna_core@1\.0\.0 exists on/);
  assert.deepEqual(r.log, []);
});

test('devkit and tickets released from another commit are skipped', (t) => {
  const { run, old } = setup(t);
  const r = run({ releases: { [TAGS.devkit]: old, [TAGS['-']]: old } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /4 released · 2 already there · 0 not done/);
  assert.equal(count(r.log, 'run devkit') + count(r.log, 'run -'), 0);
  assert.doesNotMatch(r.out, /NOT released/);
});

for (const [name, changed, tag] of [['devkit', 'packages/devkit/x.js', TAGS.devkit], ['tickets', 'tickets/x.ts', TAGS['-']]]) {
  test(`changed ${name} warns, in the dry run too`, (t) => {
    const { run, old } = setup(t, { changed });
    const r = run({ releases: { [tag]: old } }, '--dry-run');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /NOT released.*version bump/);
    assert.deepEqual(r.log, []);
  });
}

test('a release from a commit that cannot be compared is reported', (t) => {
  const r = setup(t).run({ releases: { [TAGS.devkit]: '0'.repeat(40) } }, '--dry-run');
  assert.match(r.out, /cannot compare/);
});

test('a transient release view error is retried and starts no second run', (t) => {
  const { run } = setup(t);
  const head = run({}, '--dry-run').out.match(/main = (\w+)/)[1];
  const r = run({ releases: { [TAGS.core]: head }, fail: { 'release view': 2 } });
  assert.equal(r.code, 0, r.out);
  assert.equal(count(r.log, 'run core'), 0);
});

test('release view that keeps failing stops before any run', (t) => {
  const r = setup(t).run({ fail: { 'release view': 99 } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /run the same command again to continue/);
  assert.deepEqual(r.log, []);
});

for (const [name, lostReply, posts] of [['not sent again when the gate is already gone', true, 1], ['sent again while the gate is still there', false, 2]]) {
  test(`a failed approval is ${name}`, (t) => {
    const r = setup(t).run({ fail: { approve: 1 }, lostReply });
    assert.equal(r.code, 0, r.out);
    assert.equal(count(r.log, 'approve core'), posts);
  });
}

test('a main check that keeps failing names the step', (t) => {
  const r = setup(t).run({ failCommitAfterApprove: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /main has not moved.*run the same command again/);
});

test('a failed site build only warns', (t) => {
  const { run } = setup(t);
  const head = run({}, '--dry-run').out.match(/main = (\w+)/)[1];
  const r = run({ releases: Object.fromEntries(Object.values(TAGS).map((tag) => [tag, head])), fail: { 'workflow run': 1 } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /⚠.*pages/);
});

test('--only devkit releases devkit alone while kit packages sit on another commit', (t) => {
  const { run, old } = setup(t);
  const r = run({ releases: { [TAGS.core]: old } }, '--only', 'devkit');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /1 released · 0 already there · 0 not done \(of 1\)/);
  assert.deepEqual(r.log, ['run devkit', 'approve devkit', 'run pages']);
  assert.doesNotMatch(r.out, /kit zip needs/);
});

test('--only combines with --dry-run in either order; a kit package warns', (t) => {
  const { run } = setup(t);
  for (const args of [['--dry-run', '--only', 'core'], ['--only', 'core', '--dry-run']]) {
    const r = run({}, ...args);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /plan \(1 releases.*\n.*aeterna_core@/);
    assert.match(r.out, /⚠ --only core: the kit zip still holds the older core until starter-kit is released again/);
    assert.deepEqual(r.log, []);
  }
  assert.match(run({}, '--only', 'tickets', '--dry-run').out, /nakara-tickets@/);
  const kit = run({}, '--only', 'starter-kit', '--dry-run');
  assert.equal(kit.code, 0, kit.out);
  assert.doesNotMatch(kit.out, /⚠ --only/);
});

test('an unknown --only name or a missing value exits 2', (t) => {
  const { run } = setup(t);
  const unknown = run({}, '--only', 'nope');
  assert.equal(unknown.code, 2, unknown.out);
  assert.match(unknown.out, /valid: core gate pulse devkit tickets starter-kit/);
  for (const args of [['--only'], ['--only', '--dry-run']]) {
    const r = run({}, ...args);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /usage:/);
  }
  assert.deepEqual(unknown.log, []);
});

test('an unfinished run, or an unreadable run list, means nothing is dispatched', (t) => {
  const r = setup(t).run({ unfinished: '9 https://example.test/runs/9' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /run 9 .*https:\/\/example\.test\/runs\/9.*cancel/);
  assert.deepEqual(r.log, []);
  const blind = setup(t).run({ fail: { 'run list': 99 } });
  assert.match(blind.out, /listing unfinished runs.*run the same command again/);
  assert.deepEqual(blind.log, []);
});

test('a run for another commit, or an unreadable one, is never approved', (t) => {
  for (const runSha of ['0'.repeat(40), '']) {
    const r = setup(t).run({ runSha });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /not approved.*main moved.*cancel/);
    assert.deepEqual(r.log, ['run core']);
  }
});

test('no answer at the prompt says that nothing was released', (t) => {
  const { run } = setup(t);
  for (const input of ['', 'n\n']) {
    const r = run({ input });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /nothing released/);
    assert.deepEqual(r.log, []);
  }
  assert.equal(run({ input: 'Y\n' }).code, 0);
});

test('an unreleased change is repeated by the final line, without claiming all is released', (t) => {
  const { run, old } = setup(t, { changed: 'packages/devkit/x.js' });
  const r = run({ releases: { [TAGS.devkit]: old } });
  assert.equal(r.code, 0, r.out);
  const end = r.out.slice(r.out.indexOf('== checks'));
  assert.equal(end.match(/NOT released and needs/g)?.length, 1, r.out);
  assert.match(end, /NOT everything/);
  assert.doesNotMatch(end, /✅/);
});
