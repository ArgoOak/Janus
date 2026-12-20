import type { ResolvedConfig } from '@janus/config';
import { isRepositoryPath, type Rule } from '@janus/core';

const scope = {
  events: ['pull_request'],
  isEnabled: (config: ResolvedConfig) => config.checks.files,
} as const;
const invalid = { status: 'failed', reason: 'files.invalidData' } as const;
const passed = { status: 'passed' } as const;

function fold(path: string): string {
  return path.normalize('NFC').toLowerCase();
}

function protectedFile(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return (
    name === '.env' ||
    (name.startsWith('.env.') && name !== '.env.example') ||
    /\.(?:pem|key|p12|pfx)$/.test(name)
  );
}

/** Repository settings protect both endpoints. Removing a built-in secret is allowed. */
export const sensitivePathRule: Rule<ResolvedConfig> = {
  ...scope,
  id: 'JANUS-REPO-001',
  name: 'Sensitive paths',
  requires: ['files'],
  evaluate({ config, facts }) {
    if (!facts?.files) return invalid;
    const protectedPaths = config.files.sensitivePaths.map(fold);
    const matches = (path: string, removed: boolean) => {
      const key = fold(path);
      return (
        (!removed && protectedFile(key)) ||
        protectedPaths.some((item) => (item.endsWith('/') ? key.startsWith(item) : key === item))
      );
    };
    for (const file of facts.files) {
      if (
        !isRepositoryPath(file?.path) ||
        (file.previousPath !== undefined && !isRepositoryPath(file.previousPath))
      )
        return invalid;
      if (
        matches(file.path, file.kind === 'removed') ||
        (file.previousPath !== undefined && matches(file.previousPath, false))
      ) {
        return { status: 'failed', reason: 'files.sensitive' };
      }
    }
    return passed;
  },
};

// A bare line of equals signs can be a Markdown heading underline.
const marker = /^(?:\uFEFF)?(?:<{7,}|>{7,}|\|{7,})(?:[ \t]|$)/m;

export const conflictMarkerRule: Rule<ResolvedConfig> = {
  ...scope,
  id: 'JANUS-REPO-002',
  name: 'Merge conflict markers',
  requires: ['files'],
  evaluate({ facts }) {
    if (!facts?.files) return invalid;
    for (const file of facts.files) {
      if (!isRepositoryPath(file?.path)) return invalid;
      if (file.kind === 'removed' || file.kind === 'binary') {
        if (file.content !== undefined) return invalid;
        continue;
      }
      if ((file.kind !== undefined && file.kind !== 'text') || typeof file.content !== 'string')
        return invalid;
      if (marker.test(file.content)) return { status: 'failed', reason: 'files.conflict' };
    }
    return passed;
  },
};

/** Compare each directory segment as well as the leaf, including unchanged files. */
export const pathCaseRule: Rule<ResolvedConfig> = {
  ...scope,
  id: 'JANUS-REPO-003',
  name: 'Candidate path collisions',
  requires: ['files', 'tree'],
  evaluate({ facts }) {
    if (!facts?.files || !facts.tree) return invalid;
    const paths = new Map<string, string>();
    const leaves = new Set<string>();
    for (const entry of facts.tree) {
      if (!isRepositoryPath(entry?.path) || leaves.has(entry.path)) return invalid;
      leaves.add(entry.path);
      let path = entry.path;
      while (true) {
        const key = fold(path);
        const previous = paths.get(key);
        if (previous !== undefined) {
          if (previous !== path || leaves.has(path))
            return { status: 'failed', reason: 'files.collision' };
          break;
        }
        paths.set(key, path);
        const slash = path.lastIndexOf('/');
        if (slash < 0) break;
        path = path.slice(0, slash);
      }
    }
    for (const file of facts.files) {
      if (!isRepositoryPath(file?.path)) return invalid;
      const expectedInTree = file.kind !== 'removed';
      if (leaves.has(file.path) !== expectedInTree) return invalid;
    }
    return passed;
  },
};

/** A placeholder is valid only before release and only as the sole descendant. */
export const placeholderRule: Rule<ResolvedConfig> = {
  ...scope,
  id: 'JANUS-REPO-004',
  name: 'Empty directory placeholders',
  requires: ['tree', 'versions'],
  evaluate({ facts }) {
    if (!facts?.tree || !facts.versions) return invalid;
    const occupied = new Set<string>();
    const placeholders = new Set<string>();
    for (const entry of facts.tree) {
      if (!isRepositoryPath(entry?.path)) return invalid;
      const slash = entry.path.lastIndexOf('/');
      const name = entry.path.slice(slash + 1);
      let directory = entry.path.slice(0, slash + 1);
      if (fold(name) === '.gitkeep') {
        if (facts.versions.length > 0) return { status: 'failed', reason: 'files.released' };
        if (entry.size === undefined) return invalid;
        if (name !== '.gitkeep' || !directory || entry.size !== 0 || placeholders.has(directory)) {
          return { status: 'failed', reason: 'files.placeholder' };
        }
        placeholders.add(directory);
      } else {
        occupied.add(directory);
      }
      // A child directory also makes its parent nonempty, even if it contains only a placeholder.
      while (directory) {
        directory = directory.slice(0, directory.lastIndexOf('/', directory.length - 2) + 1);
        if (occupied.has(directory)) break;
        occupied.add(directory);
      }
    }
    for (const path of placeholders) {
      if (occupied.has(path)) return { status: 'failed', reason: 'files.placeholder' };
    }
    return passed;
  },
};

export const fileRules = Object.freeze([
  sensitivePathRule,
  conflictMarkerRule,
  pathCaseRule,
  placeholderRule,
]);
