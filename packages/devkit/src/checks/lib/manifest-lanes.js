// Manifest lane helpers shared by checks that need to know which files a resource loads, and in
// which lane. FiveM expands globs alphabetically, keeps explicit entries in written order, and
// loads shared scripts before client/server. Cross-resource `@...` includes are not files of this
// resource, so they are not part of its load order.
import path from 'node:path';

// Expand one manifest entry to absolute file paths in FiveM load order (globs expand alphabetically).
export function expand(ctx, resDir, entry) {
  if (entry.startsWith('@')) return []; // cross-resource include — its own order
  if (!entry.includes('*')) return [path.join(resDir, entry)];
  const ext = path.extname(entry) || '.lua';
  const recursive = entry.includes('**');
  const base = path.join(resDir, recursive ? entry.slice(0, entry.indexOf('**')) : path.dirname(entry));
  return ctx
    .walk(base, [ext])
    .filter((f) => recursive || path.dirname(f) === path.resolve(base))
    .sort();
}

export function loadOrder(ctx, res) {
  const m = res.manifest;
  const shared = m.shared.flatMap((e) => expand(ctx, res.dir, e));
  return {
    client: [...shared, ...m.client.flatMap((e) => expand(ctx, res.dir, e))],
    server: [...shared, ...m.server.flatMap((e) => expand(ctx, res.dir, e))],
  };
}
