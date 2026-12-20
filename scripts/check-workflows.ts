import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

type ReadPin = (commit: string, path: string) => Buffer;
type Step = { uses?: unknown };
type Workflow = { jobs: Record<string, Step & { steps?: Step[] }> };

function readFromGit(root: string): ReadPin {
  const verified = new Set<string>();
  const git = (...args: string[]) =>
    execFileSync('git', ['--no-replace-objects', ...args], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
    });
  return (commit, path) => {
    if (!verified.has(commit)) {
      try {
        git('merge-base', '--is-ancestor', commit, 'HEAD');
      } catch {
        throw new Error('Missing pinned ancestor ' + commit + '. Use a complete Git checkout.');
      }
      verified.add(commit);
    }
    try {
      return git('cat-file', 'blob', commit + ':' + path);
    } catch {
      throw new Error('Missing pinned file ' + path + ' at ' + commit);
    }
  };
}

/** Inspect declarative references only. Never import a referenced Action or run its steps. */
export function checkWorkflows(root: string, readPin: ReadPin = readFromGit(root)) {
  const workflows = new Set<string>();
  const actions = new Set<string>();
  const directory = '.github/workflows/';
  function read(path: string) {
    const file = resolve(root, path);
    if (!lstatSync(file).isFile()) throw new Error('Expected a regular file at ' + path);
    return readFileSync(file);
  }

  function verify(commit: string, path: string) {
    if (!read(path).equals(readPin(commit, path))) {
      throw new Error('Pinned content differs for ' + path + ' at ' + commit);
    }
  }

  function reference(value: unknown, caller: string, job: boolean) {
    if (value === undefined) return;
    const match = typeof value === 'string' && /^([^@\s]+)@([a-f0-9]{40})$/.exec(value);
    if (!match || !match[1] || !match[2]) throw new Error('Expected a full SHA in ' + caller);
    const [, target, commit] = match;
    const owner = 'ArgoOak/Janus/';
    if (!target.toLowerCase().startsWith(owner.toLowerCase())) return;
    const path = target.slice(owner.length);
    if (job && /^\.github\/workflows\/janus-[a-z-]+\.yml$/.test(path)) {
      verify(commit, path);
      workflows.add(path);
    } else if (!job && /^actions\/[a-z-]+$/.test(path)) {
      verify(commit, path + '/action.yml');
      verify(commit, path + '/dist/index.cjs');
      actions.add(path);
    } else {
      throw new Error('Unexpected Janus reference in ' + caller);
    }
  }

  for (const name of readdirSync(resolve(root, directory))) {
    if (!/\.ya?ml$/i.test(name)) continue;
    const path = directory + name;
    const workflow = parse(read(path).toString('utf8')) as Workflow;
    for (const job of Object.values(workflow.jobs)) {
      reference(job.uses, path, true);
      for (const step of job.steps ?? []) reference(step.uses, path, false);
    }
  }
  if (workflows.size !== 3 || actions.size !== 8)
    throw new Error('Expected references to all three reusable workflows and eight Actions.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkWorkflows(resolve(import.meta.dirname, '..'));
  console.log('Verified workflow pins, Action manifests and distributions.');
}
