// SPDX-License-Identifier: MIT
// Compare an unzipped package release with its source folder, by files on disk only (no git history).
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

function requireExists(file, name) {
  if (!existsSync(file)) throw new Error(`${name} does not exist: ${file}`);
}

// Walk without following symlinks; paths are POSIX relative to `root`.
function walk(root, { source = false } = {}) {
  const files = new Map();
  const others = new Set();
  const visit = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      if (source && (rel.startsWith('.') || rel.startsWith('spec/'))) continue;
      const full = path.join(dir, name);
      const stat = lstatSync(full);
      if (stat.isDirectory()) {
        if (source && rel === 'spec') continue;
        visit(full, rel);
      } else if (stat.isFile()) {
        files.set(rel, full);
      } else {
        others.add(rel);
      }
    }
  };
  visit(root, '');
  return { files, others };
}

export function compareRelease({ releasedDir, sourceDir, licenseFile }) {
  requireExists(releasedDir, 'releasedDir');
  requireExists(sourceDir, 'sourceDir');
  requireExists(licenseFile, 'licenseFile');

  const released = walk(releasedDir);
  const source = walk(sourceDir, { source: true });

  const problems = new Set();
  for (const rel of released.others) problems.add(`not a regular file: ${rel}`);
  for (const rel of source.others) problems.add(`not a regular file: ${rel}`);

  // The source LICENSE always comes from the repository, not the package folder.
  source.files.set('LICENSE', licenseFile);
  source.others.delete('LICENSE');

  const paths = new Set([...released.files.keys(), ...source.files.keys()]);
  for (const rel of paths) {
    if (rel.endsWith('.md')) continue;
    if (released.others.has(rel) || source.others.has(rel)) continue;
    const inRelease = released.files.has(rel);
    const inSource = source.files.has(rel);
    if (!inRelease) {
      problems.add(`missing in the release: ${rel}`);
    } else if (!inSource) {
      problems.add(`not in the source: ${rel}`);
    } else if (!readFileSync(released.files.get(rel)).equals(readFileSync(source.files.get(rel)))) {
      problems.add(`changed: ${rel}`);
    }
  }
  return [...problems].sort();
}
