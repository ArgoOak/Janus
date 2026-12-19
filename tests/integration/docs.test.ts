import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const ignored = new Set(['.git', 'node_modules', 'coverage', 'dist']);

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && !ignored.has(entry.name)) yield* sourceFiles(path);
    if (entry.isFile()) yield path;
  }
}

it('resolves local Markdown links within the project', () => {
  const broken: string[] = [];
  for (const file of sourceFiles(root)) {
    if (!file.endsWith('.md')) continue;
    const body = readFileSync(file, 'utf8');
    for (const [, url] of body.matchAll(/\]\(([^)\s]+)\)/g)) {
      const path = url?.split('#')[0];
      if (!path || /^[a-z]+:/i.test(path)) continue;
      const target = resolve(dirname(file), decodeURIComponent(path));
      if (!(target === root || target.startsWith(root + sep)) || !existsSync(target)) {
        broken.push(`${file} -> ${path}`);
      }
    }
  }
  expect(broken).toEqual([]);
});
