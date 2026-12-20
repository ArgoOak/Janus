import { loadTargetConfig, resolveConfig, type ResolvedConfig } from '@janus/config';
import {
  type BranchRef,
  type JanusEvent,
  type JanusFacts,
  type JanusInput,
  type Repository,
} from '@janus/core';
import { count, ensure, id, reader, record, repository, sameRepo, sha, text } from './api.js';
import { blob, decode, leaves, readTag, readTree } from './git.js';
import { changes, commits, pull, verifyPull } from './pull.js';
import { checks, history, type RequiredCheck } from './releases.js';

export type { RequiredCheck } from './releases.js';

/** Only the payload comes from the event. Supply policy and target pins independently. */
export type GitHubContext = {
  readonly repository: Repository;
  readonly payload: unknown;
  readonly requiredChecks?: readonly RequiredCheck[];
  readonly facts?: readonly (keyof JanusFacts)[];
} & (
  | { readonly eventName: 'pull_request' }
  | { readonly eventName: 'push' | 'release'; readonly target: BranchRef }
);

type Collected = { -readonly [K in keyof JanusFacts]: JanusFacts[K] };

/** Failed reads remain unknown, never empty. The executor will block dependent rules. */
async function collect<K extends keyof JanusFacts>(
  facts: Collected,
  key: K,
  read: () => Promise<Required<JanusFacts>[K]>,
) {
  try {
    facts[key] = await read();
  } catch {
    /* No private API or decoder error enters a report. */
  }
}

export async function readGitHubInput(
  context: GitHubContext,
  token?: string,
): Promise<JanusInput<ResolvedConfig>> {
  const payload = record(context.payload);
  const repo = repository(payload.repository);
  sameRepo(repo, context.repository);
  const api = reader(repo, token);
  sameRepo(repo, repository(await api.one('')));
  const pr =
    context.eventName === 'pull_request'
      ? pull(payload.pull_request, repo, count(payload.number))
      : undefined;
  const target = context.eventName === 'pull_request' ? pr?.target : context.target;
  ensure(target);
  sameRepo(repo, target.repository);
  const pin = { repository: repo, name: text(target.name), sha: sha(target.sha) };
  const targetTree = await readTree(api, pin.sha);
  const config = resolveConfig(
    await loadTargetConfig({ target: pin }, async ({ path }) => {
      const entry = targetTree.get(path);
      if (!entry) return { kind: 'missing' };
      ensure(entry.mode === '100644' || entry.mode === '100755');
      return { kind: 'found', text: decode(await blob(api, entry, 64 * 1024)) };
    }),
  );
  const facts: Collected = {};
  const wants = (key: keyof JanusFacts) => !context.facts || context.facts.includes(key);
  let event: JanusEvent;
  if (pr) {
    event = pr;
    const snapshot = await verifyPull(api, pr);
    if (config.checks.commitMessage && wants('commits'))
      await collect(facts, 'commits', () => commits(api, pr, snapshot.commits));
    if (config.checks.files) {
      if (wants('tree') || wants('files')) {
        const tree = await readTree(api, pr.source.sha);
        if (wants('tree')) facts.tree = leaves(tree);
        if (wants('files'))
          await collect(facts, 'files', () => changes(api, pr, snapshot.changed_files, tree));
      }
      if (wants('versions'))
        await collect(facts, 'versions', () => history(api, config.tags.prefix));
    }
    await verifyPull(api, pr);
  } else {
    let current: string | undefined;
    if (context.eventName === 'push') {
      const ref = text(payload.ref);
      const after = sha(payload.after);
      ensure(payload.deleted === false);
      if (ref.startsWith('refs/heads/')) {
        return {
          config,
          event: {
            kind: 'branch',
            target: pin,
            source: { repository: repo, name: text(ref.slice(11)), sha: after },
          },
          facts,
        };
      }
      ensure(ref.startsWith('refs/tags/'));
      event = { kind: 'tag', target: pin, tag: await readTag(api, ref.slice(10), after) };
    } else {
      ensure(
        context.eventName === 'release' &&
          ['created', 'published', 'prereleased', 'released'].includes(text(payload.action)),
      );
      const release = record(payload.release);
      current = id(release.id);
      const name = text(release.tag_name);
      ensure(name.startsWith(config.tags.prefix));
      const tag = await readTag(api, name);
      event = { kind: 'release', target: pin, tag, version: name.slice(config.tags.prefix.length) };
      if (config.checks.release) {
        if (wants('tree')) facts.tree = leaves(targetTree);
        const required = context.requiredChecks;
        if (required) {
          if (wants('requiredChecks')) facts.requiredChecks = required.map((item) => item.name);
          if (wants('checkResults'))
            await collect(facts, 'checkResults', () => checks(api, pin.sha, required));
        }
      }
    }
    if (config.checks.version && wants('versions'))
      await collect(facts, 'versions', () => history(api, config.tags.prefix, current));
  }
  return { config, event, facts };
}
