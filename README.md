# Janus

[![简体中文](docs/badges/language.svg)](README.zh-CN.md)
[![Design and roadmap](docs/badges/roadmap.svg)](docs/README.md)
[![Contribute](docs/badges/contribute.svg)](CONTRIBUTING.md)
[![Security](docs/badges/security.svg)](SECURITY.md)

Janus is a toolkit for sharing GitHub branch and tag policies across repositories. It provides reusable Actions, workflows and repository rulesets. Janus runs its own PR checks.

Use `@janus/rules` to check branch names, PR sources, titles, commit messages, files, release versions, annotated tags and release readiness locally. The internal `@janus/config` package defines configuration types. The [v1 JSON Schema](schemas/janus.schema.json) describes the repository file. Use `parseConfigYaml(text)` to validate a single YAML 1.2 document up to 64 KiB. It returns the settings supplied in the file. Use `resolveConfig` to apply defaults and the selected preset. The internal GitHub adapter is read-only. `@janus/core` runs and aggregates rules. `@janus/reporter` renders console and Markdown reports from the same results. Standalone Actions and reusable workflows are available for local review. The first planned release is `v0.1.0`. During the `0.x` trial, review the [changelog](CHANGELOG.md) before upgrading. The [shared ruleset policy](scripts/ruleset-policy.ts) resolves nine policies for personal and organization repositories in memory. See the [personal](rulesets/personal) and [organization](rulesets/organization) JSON files. They are disabled and name Vestigor. Before reuse, replace the [owner and app bindings](configs/ruleset-bindings.yml) with verified values and run `npm run generate:rulesets`. This command writes local files only.

## Import repository rules

Follow the [import and recovery guide](docs/guides/rulesets.md). The [offline example](examples/rulesets) demonstrates a custom production branch, tag prefix and separate release owner. Run `npm run check:rulesets` to compare all 18 local files without changing them.

## Run locally

Use Node.js 24, npm and a full Git clone. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm run check
```

The checks run ESLint, Prettier, TypeScript, distribution checks, Vitest with coverage and the workspace build. Run `npm run check:actions` to compare the eight bundles and pinned Janus files without rewriting them. This requires the referenced commits in local Git history. Use `npm run build:actions` to regenerate bundles after intentional source changes. Run `npm test` to repeat just the tests. No GitHub credentials are required.

## Choose a preset

[Install PR checks](examples/pull-request/README.md) with one configuration file and one read-only workflow. The guide includes passing and failing PRs for each preset.

| Template                         | Enabled checks                        | Commit message mode |
| -------------------------------- | ------------------------------------- | ------------------- |
| [Minimal](configs/minimal.yml)   | Branch names and pull request sources | Off                 |
| [Standard](configs/standard.yml) | All eight groups                      | Relaxed             |
| [Strict](configs/strict.yml)     | All eight groups                      | Strict              |

Copy one template to `.github/janus.yml` in the target repository. If the file already exists, edit its `preset` field and review any explicit overrides. Preset names are case-sensitive. Omitting the field selects Standard. The templates configure Janus locally. They do not install a workflow or change GitHub rulesets.

## Validate and resolve configuration

After building, run this example in a Node.js ES module at the workspace root.

```js
import { readFileSync } from 'node:fs';
import { parseConfigYaml, resolveConfig } from '@janus/config';

const file = parseConfigYaml(readFileSync('configs/strict.yml', 'utf8'));
const config = resolveConfig(file, { locale: 'en' });
console.log(config.preset, config.messages.commitMode); // Strict Strict
```

Use the number `1` for the top-level `version` field. Missing or malformed versions raise `JANUS-ERR-CONFIG-007`. An unsupported format such as `version: 2` raises `JANUS-ERR-CONFIG-019` before Janus interprets v1 settings. Use a compatible build or review each field against the [v1 schema](schemas/janus.schema.json) before changing the version.

Always call `resolveConfig` after parsing. It checks the combined settings. For example, setting only the production branch to `develop` conflicts with the default integration branch and raises `JANUS-ERR-CONFIG-012`. Choose distinct branches. Leave at least one check group enabled.

Invalid input throws a `JanusError`. Keep the check blocked and report its code. For repository checks, use `loadTargetConfig(event, read)` with a trusted reader pinned to the target commit. Only a confirmed missing file returns `undefined`. Pass that result to `resolveConfig` to select Standard defaults. Callers can only override the report locale. Repository settings override preset fields and replace entire lists.

## Check a pull request and preview the report

After building, run this ES module at the repository root. Change `fix/task-name` to `fix/owner/task` to see an extra path segment rejected. A01 checks the name and length. A02 checks the source repository and the branch pair. Change the target to `master` to see a valid task name fail A02.

```js
import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry } from '@janus/core';
import { renderReports } from '@janus/reporter';
import {
  branchNameRule,
  pullRequestSourceRule,
  pullRequestTitleRule,
  commitMessageRule,
  fileRules,
} from '@janus/rules';

const repository = { id: '101', fullName: 'example/project' };
const target = { repository, name: 'develop', sha: 'a'.repeat(40) };
const source = { repository, name: 'fix/task-name', sha: 'b'.repeat(40) };
const event = {
  kind: 'pull_request',
  number: 1,
  title: 'fix(ui): restore search button',
  target,
  source,
};
const config = resolveConfig(undefined);
const facts = {
  commits: [{ sha: source.sha, message: 'fix(ui): restore search button' }],
  files: [{ path: 'src/search.ts', content: 'export const enabled = true;' }],
  tree: [{ path: 'src/search.ts' }, { path: 'docs/.gitkeep', size: 0 }],
  versions: [],
};
const registry = new RuleRegistry([
  branchNameRule,
  pullRequestSourceRule,
  pullRequestTitleRule,
  commitMessageRule,
  ...fileRules,
]);
const results = executeRules(registry, { event, config, facts });
const report = renderReports(results, config.locale);
process.stdout.write(report.consoleText);
```

A03 checks the PR title. Remove the `fix(ui): ` prefix to see the third check fail. Use `type(scope)!: description` with an allowed type from `messages.types` and one space after the colon. Scope and `!` are optional. `messages.titleMaxLength` defaults to 100 Unicode code points for the full title. Standard and Strict enable A03 by default. Minimal disables it.

A04 checks the first line of each entry in `facts.commits`. Change only `message` to `work in progress`. The default `Relaxed` mode warns and allows the PR if all other checks pass. Set the first argument of `resolveConfig` to `{ version: 1, preset: 'Strict' }` to block the same change. Minimal skips A04 by default. When enabled, supply the complete commit list. Never substitute an empty array for a failed read.

A07 groups four checks in `fileRules`. Change `content` to `'<<<<<<< HEAD'` to detect a conflict marker, or add `{ path: 'SRC/other.ts' }` to `tree` to detect inconsistent directory casing.

Supply all changes and their complete candidate text in `files`. Mark binaries and deletions with `kind: 'binary'` and `kind: 'removed'`. Include every candidate file in `tree` and give each `.gitkeep` a byte `size`. Supply existing releases, including prereleases, in `versions`. Block the check if collection is incomplete.

Set `files.sensitivePaths` to `['private/', 'config/local.json']` in the target configuration to protect additional paths. End directory names with `/`. Built-in checks cover `.env`, `.env.*` except `.env.example`, and files ending in `.pem`, `.key`, `.p12` or `.pfx`.

With the defaults, task branches from either repository may target only `develop`. Only upstream `release/X.Y.Z` and `hotfix/X.Y.Z` may target `master`. These branches and upstream `master` may also sync back to `develop`. For real events, obtain both repository IDs from trusted event data and keep them as decimal strings.

Use `report.markdown` for a Markdown summary and `report.summary.canProceed` for the gate decision. The renderer returns text without writing files or posting to GitHub.

Reports default to English (`en`). Pass `'zh-CN'` as the second argument to `renderReports` for Simplified Chinese. The summary, rule IDs and error codes stay the same.

For a `JanusError` raised before results are available, import `formatDiagnostic` from `@janus/reporter` and call `formatDiagnostic(error.code, 'en')`. Keep the check blocked and display the error code alongside the returned text.

## Check a version candidate

After building, run this standalone ES module from the repository root. It checks a simulated tag without creating one.

```js
import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { versionRule, tagRule } from '@janus/rules';

const target = {
  repository: { id: '101', fullName: 'example/project' },
  name: 'release/1.2.4',
  sha: 'a'.repeat(40),
};
const event = {
  kind: 'tag',
  target,
  tag: { name: 'v1.2.4-rc.1', commitSha: target.sha, annotated: true },
};
const facts = { versions: ['2.0.0', '1.2.4-beta.10', '1.2.3'] };
const config = resolveConfig(undefined);
const results = executeRules(new RuleRegistry([versionRule, tagRule]), { config, event, facts });
console.log(renderReports(results, 'en').consoleText);
```

The candidate passes because `rc.1` follows `beta.10` for the same patch. A release on the `2.0` line does not block maintenance on `1.2`. Change the tag to `v1.2.4-beta.10` to see a duplicate or `v1.2.4-beta.9` to see a regression.

Supply the complete prior release history without tag prefixes, including prereleases. For a `release` event, also set `event.version` to the exact version without the prefix. [A05](docs/architecture/rule-engine.md#a05-版本检查) checks version order. [A06](docs/architecture/rule-engine.md#a06-标签检查) checks the annotation, source branch and resolved commit. Either check can block the candidate.

For a prerelease, pin the matching `release/X.Y.Z` branch. For a stable version, pin `branches.production` (default `master`). Obtain `target.sha` independently from the trusted branch. Resolve the tag to its commit for `tag.commitSha`. Supply `annotated: true` only after verifying the tag object type. In this example, change `annotated` to `false`, the target branch to `develop`, or `commitSha` to `'b'.repeat(40)` to see each failure separately. The rules only read the supplied snapshots.

## Check release readiness

Run this standalone ES module after building. It simulates the first `v0.1.0` release without writing a tag or publishing anything. The tag has no prerelease suffix, so the example uses `master`. Use `checkRelease` to check the version, tag, files and required results together.

```js
import { resolveConfig } from '@janus/config';
import { renderReports } from '@janus/reporter';
import { checkRelease } from '@janus/rules';

const sha = 'a'.repeat(40);
const event = {
  kind: 'release',
  target: {
    repository: { id: '101', fullName: 'example/project' },
    name: 'master',
    sha,
  },
  version: '0.1.0',
  tag: { name: 'v0.1.0', annotated: true, commitSha: sha },
};
const facts = {
  versions: [],
  tree: [
    { path: 'CHANGELOG.md', size: 128 },
    { path: 'LICENSE', size: 1024 },
    { path: '.github/workflows/ci.yml', size: 512 },
  ],
  requiredChecks: ['quality', 'governance'],
  checkResults: [
    { name: 'quality', status: 'passed', commitSha: sha },
    { name: 'governance', status: 'passed', commitSha: sha },
  ],
};
const results = checkRelease({ config: resolveConfig(undefined), event, facts });
const report = renderReports(results, 'en');
console.log(report.consoleText);
if (!report.summary.canProceed) process.exitCode = 1;
```

Keep both required names and remove the second result to see a missing check. Add `{ path: 'docs/.gitkeep', size: 0 }` to the tree to block the first release. The example names and sizes are synthetic. Supply the full candidate tree, including verified sizes for the root changelog, license and workflow files. Obtain required names from trusted policy separately from the results. Verify each result's origin and commit before passing it in.

Use Standard or Strict. Disabling a required group blocks the complete check. Read the [release checklist](docs/architecture/rule-engine.md#a08-发布检查) before integrating. The caller must stop on errors and still needs authorization to publish.

## Read a GitHub event

After building, call the adapter from trusted Node.js code. This example checks only PR source policy. Supply a trusted repository identity such as `{ id: '101', fullName: 'example/project' }`, the GitHub PR payload and a read-only token. The example performs no request until called.

```js
import { readGitHubInput } from '@janus/github';
import { executeRules, RuleRegistry } from '@janus/core';
import { pullRequestSourceRule } from '@janus/rules';
import { renderReports } from '@janus/reporter';

export async function previewSource(repository, payload, readToken) {
  const input = await readGitHubInput(
    { eventName: 'pull_request', repository, payload, facts: [] },
    readToken,
  );
  const results = executeRules(new RuleRegistry([pullRequestSourceRule]), input);
  return renderReports(results, input.config.locale);
}
```

Omit `facts` to collect all inputs needed by enabled groups. Stop on errors. For push and release events, pass an independently pinned target. See the [adapter contract](docs/architecture/github.md) for limits and permissions. Run `npx --no-install vitest run packages/github/tests/adapter.test.ts` to try the synthetic cases offline.

## Run a standalone Action

The eight Node.js 24 entry points have been bundled and tested locally. They are not released yet. To check a PR source once the bundles are available, replace the placeholder with the full SHA of a reviewed commit. This example does not check out or run PR code.

```yaml
on:
  pull_request:
    branches: [master, develop]
    types: [opened, synchronize, reopened, edited, ready_for_review]
permissions:
  contents: read
  pull-requests: read
jobs:
  check-source:
    runs-on: ubuntu-latest
    steps:
      - uses: ArgoOak/Janus/actions/pull-request-source@<reviewed-full-commit-sha>
```

| Path                          | Policy                  | Event                 |
| ----------------------------- | ----------------------- | --------------------- |
| `actions/branch-name`         | A01 Branch name         | PR or branch push     |
| `actions/pull-request-source` | A02 Pull request source | PR                    |
| `actions/pull-request-title`  | A03 Pull request title  | PR                    |
| `actions/commit-message`      | A04 Commit messages     | PR                    |
| `actions/version`             | A05 Release version     | Tag push or `release` |
| `actions/tag`                 | A06 Annotated tag       | Tag push or `release` |
| `actions/files`               | A07 Repository files    | PR                    |
| `actions/release`             | A08 Release readiness   | `release`             |

- `token` defaults to `github.token`. Grant `contents: read`, plus `pull-requests: read` for PRs or `checks: read` for release readiness. Set `locale` to `en` or `zh-CN` to override the target configuration's report language.
- PRs read policy from the base commit. For pushes and releases, provide an independently verified branch name in `target_branch` and its full commit SHA in `target_sha`. Never derive trust from the candidate tag or push SHA.
- `actions/release` also requires `required_checks` from trusted policy, such as `'[{"name":"quality","appId":"123"}]'`. Substitute the actual check name and app ID. The Action verifies the version, tag, file tree and required check results together.
- Read the report in the logs and step summary. For a `status` of `passed` or `warning`, the output `can_proceed` is the string `true`. Failures, skips and invalid inputs return `false` and a nonzero exit code. Select only enabled checks that apply to the event.

## Call a reusable workflow

Use separate workflow files in the calling repository. Once it can access both the workflow and its pinned Actions, replace `<reviewed-workflow-sha>` with a reviewed full commit SHA containing the workflow. Allow Janus in the caller's Actions settings. No custom secrets or candidate checkout are needed. Optionally set `locale: en` under `with`.

- PR checks run in order for branch name, source, title, commits and files. Invalid sources stop the remaining steps. The complete workflow requires all five checks enabled, as in Standard and Strict. With Minimal, call A01 and A02 individually.
- Tag pushes check the annotated tag and version. Release events run the full A08 readiness check. The example uses `published`, which can gate downstream work but cannot prevent an already published release.
- Adapt `master` and `v*` to your policy. Before tagging, independently verify the target branch commit and update the trusted repository variable `JANUS_TARGET_SHA`. Verify it again at release time. Set `JANUS_REQUIRED_CHECKS` to the check array JSON described above. Pin targets per candidate for concurrent releases to avoid sharing a mutable SHA.

```yaml
on:
  pull_request:
    branches: [master, develop]
    types: [opened, synchronize, reopened, edited, ready_for_review]
jobs:
  policy:
    permissions:
      contents: read
      pull-requests: read
    uses: ArgoOak/Janus/.github/workflows/janus-pr.yml@<reviewed-workflow-sha>
```

```yaml
on:
  push:
    tags: ['v*']
jobs:
  policy:
    permissions:
      contents: read
    uses: ArgoOak/Janus/.github/workflows/janus-tag.yml@<reviewed-workflow-sha>
    with:
      target_branch: master
      target_sha: ${{ vars.JANUS_TARGET_SHA }}
```

```yaml
on:
  release:
    types: [published]
jobs:
  policy:
    permissions:
      contents: read
      checks: read
    uses: ArgoOak/Janus/.github/workflows/janus-release.yml@<reviewed-workflow-sha>
    with:
      target_branch: master
      target_sha: ${{ vars.JANUS_TARGET_SHA }}
      required_checks: ${{ vars.JANUS_REQUIRED_CHECKS }}
```

Downstream jobs should declare `needs: policy` and require `needs.policy.result == 'success' && needs.policy.outputs.can_proceed == 'true'`. A skipped, cancelled or failed check or a missing output must block progression. The workflows do not modify the repository, tags or releases.

## Choose a contribution

Read the [task list](docs/planning/TASKS.md). Start a branch such as `docs/getting-started` from `develop` in your fork and submit a PR to `develop`. Only same-repository release and hotfix branches may target `master`.

[MIT License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Changelog](CHANGELOG.md)
