import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  getPullRequestOrigin,
  type BranchRef,
  type JanusEvent,
  type JanusInput,
  type PullRequestEvent,
  type TagRef,
} from '../src/index.js';

const target: BranchRef = {
  repository: { id: '9007199254740992', fullName: 'example/project' },
  name: 'master',
  sha: 'a'.repeat(40),
};

function pullRequest(id: string, fullName = target.repository.fullName): PullRequestEvent {
  return {
    kind: 'pull_request',
    target,
    source: { repository: { id, fullName }, name: 'release/1.0.0', sha: 'b'.repeat(40) },
    number: 3,
    title: 'release: prepare 1.0.0',
  };
}

describe('pull request origin', () => {
  it('compares IDs without converting large values to numbers or trusting names', () => {
    expect(getPullRequestOrigin(pullRequest('9007199254740993'))).toBe('fork');
    expect(getPullRequestOrigin(pullRequest(target.repository.id, 'old/project'))).toBe(
      'same-repository',
    );
  });

  it.each(['', '0', '01', '-1', ' 1', '1.0', '1e2', 'abc'])(
    'rejects invalid ID %j on either side',
    (id) => {
      const pr = pullRequest(target.repository.id);
      const invalidTarget = { ...target, repository: { ...target.repository, id } };
      expect(() => getPullRequestOrigin(pullRequest(id))).toThrow(TypeError);
      expect(() => getPullRequestOrigin({ ...pr, target: invalidTarget })).toThrow(TypeError);
      expect(() => getPullRequestOrigin({ ...pullRequest(id), target: invalidTarget })).toThrow(
        TypeError,
      );
    },
  );
});

describe('normalized inputs', () => {
  it('distinguishes uncollected facts from an empty result', () => {
    const input: JanusInput<{ preset: string }> = {
      config: { preset: 'Standard' },
      event: pullRequest('42'),
      facts: { files: [] },
    };
    expect(input.facts?.files).toEqual([]);
    expect(input.facts?.commits).toBeUndefined();
    expectTypeOf(input.config).toEqualTypeOf<{ readonly preset: string }>();
    expectTypeOf(input.facts?.versions).toEqualTypeOf<readonly string[] | undefined>();
  });

  it('requires event-specific fields and separates the tag commit from the trusted target', () => {
    const tag: TagRef = { name: 'v1.0.0', commitSha: 'c'.repeat(40), annotated: true };
    const events: JanusEvent[] = [
      { kind: 'branch', target, source: pullRequest('42').source },
      { kind: 'tag', target, tag },
      { kind: 'release', target, tag, version: '1.0.0' },
    ];
    for (const event of events) {
      if (event.kind === 'release' || event.kind === 'tag') {
        expect(event.tag.commitSha).not.toBe(event.target.sha);
      }
    }
    expectTypeOf<Omit<PullRequestEvent, 'source'>>().not.toMatchTypeOf<JanusEvent>();
    expectTypeOf<{
      kind: 'release';
      target: BranchRef;
      tag: TagRef;
    }>().not.toMatchTypeOf<JanusEvent>();
  });
});
