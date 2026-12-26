// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compareRelease } from '../compare.mjs';

function setup(t, { license = 'repo license\n' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kit-zip-compare-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const releasedDir = path.join(dir, 'released');
  const sourceDir = path.join(dir, 'source');
  const licenseFile = path.join(dir, 'LICENSE');
  mkdirSync(releasedDir);
  mkdirSync(sourceDir);
  writeFileSync(licenseFile, license);
  const put = (root, rel, content) => {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  };
  const link = (root, rel, target) => {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    symlinkSync(target, full);
  };
  const compare = () => compareRelease({ releasedDir, sourceDir, licenseFile });
  return { dir, releasedDir, sourceDir, licenseFile, put, link, compare };
}

test('identical folders have no problems', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'fxmanifest.lua', "fx_version 'cerulean'\n");
  f.put(f.sourceDir, 'fxmanifest.lua', "fx_version 'cerulean'\n");
  f.put(f.releasedDir, 'client/main.lua', 'print(1)\n');
  f.put(f.sourceDir, 'client/main.lua', 'print(1)\n');
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  assert.deepEqual(f.compare(), []);
});

test('a changed byte in a lua file is reported', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  f.put(f.releasedDir, 'client/main.lua', Buffer.from([0x70, 0x00, 0x31]));
  f.put(f.sourceDir, 'client/main.lua', Buffer.from([0x70, 0x00, 0x32]));
  assert.deepEqual(f.compare(), ['changed: client/main.lua']);
});

test('a file missing in the release is reported', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  f.put(f.sourceDir, 'server/main.lua', 'print(1)\n');
  assert.deepEqual(f.compare(), ['missing in the release: server/main.lua']);
});

test('an extra file in the release is reported', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  f.put(f.releasedDir, 'extra.lua', 'print(1)\n');
  assert.deepEqual(f.compare(), ['not in the source: extra.lua']);
});

test('markdown documentation is ignored on both sides', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  f.put(f.releasedDir, 'README.md', 'release readme\n');
  f.put(f.sourceDir, 'README.md', 'source readme\n');
  f.put(f.sourceDir, 'CHANGELOG.md', 'source changelog\n');
  f.put(f.releasedDir, 'docs/notes.md', 'release notes\n');
  assert.deepEqual(f.compare(), []);
});

test('spec and dot files are skipped in the source only', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  f.put(f.sourceDir, 'spec/only_spec.lua', 'source only\n');
  f.put(f.sourceDir, '.only-dot', 'source only\n');
  for (const rel of ['spec/foo_spec.lua', '.hidden', '.config/a.lua']) {
    f.put(f.sourceDir, rel, 'same\n');
    f.put(f.releasedDir, rel, 'different\n');
  }
  f.link(f.sourceDir, 'spec/link.lua', 'only_spec.lua');
  assert.deepEqual(f.compare(), [
    'not in the source: .config/a.lua',
    'not in the source: .hidden',
    'not in the source: spec/foo_spec.lua',
  ]);
});

test('LICENSE comes from the repository and a change is reported', (t) => {
  const f = setup(t, { license: 'repo license\n' });
  f.put(f.sourceDir, 'LICENSE', 'stale source license\n');
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  assert.deepEqual(f.compare(), []);
  f.put(f.releasedDir, 'LICENSE', 'released license\n');
  assert.deepEqual(f.compare(), ['changed: LICENSE']);
});

test('a symlink on either side is reported and not followed', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  f.put(f.dir, 'target.lua', 'print(1)\n');
  f.link(f.sourceDir, 'source-link.lua', path.join(f.dir, 'target.lua'));
  f.link(f.releasedDir, 'release-link.lua', path.join(f.dir, 'target.lua'));
  assert.deepEqual(f.compare(), [
    'not a regular file: release-link.lua',
    'not a regular file: source-link.lua',
  ]);
});

test('several problems are returned sorted', (t) => {
  const f = setup(t);
  f.put(f.releasedDir, 'LICENSE', 'repo license\n');
  f.put(f.releasedDir, 'z.lua', 'release\n');
  f.put(f.sourceDir, 'z.lua', 'source\n');
  f.put(f.releasedDir, 'y.lua', 'extra\n');
  f.put(f.sourceDir, 'x.lua', 'missing\n');
  f.put(f.dir, 'target.lua', 'same\n');
  f.link(f.releasedDir, 'w.lua', path.join(f.dir, 'target.lua'));
  assert.deepEqual(f.compare(), [
    'changed: z.lua',
    'missing in the release: x.lua',
    'not a regular file: w.lua',
    'not in the source: y.lua',
  ]);
});

test('a missing released folder, source folder or license file throws naming the path', (t) => {
  const f = setup(t);
  const missing = path.join(f.dir, 'does-not-exist');
  assert.throws(
    () => compareRelease({ releasedDir: missing, sourceDir: f.sourceDir, licenseFile: f.licenseFile }),
    (err) => err instanceof Error && err.message.includes(missing),
  );
  assert.throws(
    () => compareRelease({ releasedDir: f.releasedDir, sourceDir: missing, licenseFile: f.licenseFile }),
    (err) => err instanceof Error && err.message.includes(missing),
  );
  assert.throws(
    () => compareRelease({ releasedDir: f.releasedDir, sourceDir: f.sourceDir, licenseFile: missing }),
    (err) => err instanceof Error && err.message.includes(missing),
  );
});
