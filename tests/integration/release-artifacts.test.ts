import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r', '');
const { packages, version } = JSON.parse(read('package-lock.json')) as {
  version: string;
  packages: Record<
    string,
    { version?: string; license?: string; dependencies?: Record<string, string> }
  >;
};
const actions = readdirSync('actions', { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== 'src')
  .map((entry) => entry.name);

const workspaces = readdirSync('packages', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => 'packages/' + entry.name);

it('keeps workspace versions and internal dependencies aligned with the lockfile', () => {
  for (const path of ['', ...workspaces]) {
    const manifest = JSON.parse(read(join(path, 'package.json'))) as {
      version: string;
      dependencies?: Record<string, string>;
    };
    expect(manifest.version, path).toBe(version);
    expect(packages[path]?.version, path).toBe(version);
    expect(packages[path]?.dependencies, path).toEqual(manifest.dependencies);
    for (const [name, spec] of Object.entries(manifest.dependencies ?? {})) {
      if (name.startsWith('@janus/')) expect(spec, name).toBe(version);
    }
  }
});

it('matches the project license with each workspace and its lock entry', () => {
  const license = read('LICENSE');
  expect(license).toMatch(/^MIT License\n/);
  expect(license).toContain('ArgoOak');
  expect(license).toContain('Permission is hereby granted');
  expect(license).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  for (const path of ['', ...workspaces]) {
    expect(JSON.parse(read(join(path, 'package.json')))).toMatchObject({ license: 'MIT' });
    expect(packages[path]).toMatchObject({ license: 'MIT' });
  }
});

const rows = read('THIRD_PARTY_NOTICES.md')
  .split('\n')
  .filter((line) => line.startsWith('|'))
  .slice(2)
  .map((line) =>
    line
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim()),
  );

it('lists unique bundled dependencies with exact versions and licenses', () => {
  expect(actions).toHaveLength(8);
  expect(rows.length).toBeGreaterThan(0);
  expect(new Set(rows.map(([name]) => name)).size).toBe(rows.length);
  for (const [name, version, license] of rows) {
    const path = 'node_modules/' + name;
    expect(packages[path]).toMatchObject({ version, license });
    expect(JSON.parse(read(join(path, 'package.json')))).toMatchObject({ name, version, license });
  }
});

it.each(actions)('ships the complete dependency notices in %s', (name) => {
  const bundle = read(join('actions', name, 'dist/index.cjs'));
  const headers = [...bundle.matchAll(/^\/\/ (\S+) (\d+\.\d+\.\d+\S*)$/gm)].map(
    ([, dependency, version]) => [dependency, version],
  );
  expect(headers).toEqual(rows.map(([dependency, version]) => [dependency, version]));
  for (const [dependency, version] of rows) {
    const license = read('node_modules/' + dependency + '/LICENSE').trimEnd();
    expect(license.length).toBeGreaterThan(0);
    const text = bundle.split('// ' + dependency + ' ' + version + '\n')[1];
    const notice = text
      ?.split('\n')
      .slice(0, license.split('\n').length)
      .map((line) => line.replace(/^\/\/ ?/, ''))
      .join('\n');
    expect(notice, dependency).toBe(
      license
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n'),
    );
  }
});
