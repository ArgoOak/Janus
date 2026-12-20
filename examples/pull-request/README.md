# Add Janus to pull requests

[简体中文](README.zh-CN.md) · [Janus](../../README.md)

Choose **one row**. For a first trial use Standard. It checks pull requests without blocking a change solely because of a poorly formatted commit subject.

| Preset   | Copy to `.github/janus.yml`                | Copy to `.github/workflows/janus.yml` | PR checks                                                 |
| -------- | ------------------------------------------ | ------------------------------------- | --------------------------------------------------------- |
| Minimal  | [minimal.yml](../../configs/minimal.yml)   | [minimal.yml](minimal.yml)            | Branch name and source                                    |
| Standard | [standard.yml](../../configs/standard.yml) | [full.yml](full.yml)                  | Branch name, source, title, commits (warnings) and files  |
| Strict   | [strict.yml](../../configs/strict.yml)     | [full.yml](full.yml)                  | Same checks, with invalid commit messages blocking the PR |

## Install

1. Review the two files and their pinned commits. These examples use tested development commits ahead of the planned `v1.0.0-alpha.1`. Check that the caller can access the workflow and its Actions. Keep the full commit IDs. No checkout or custom secret is needed.
2. Add the files to each target branch through your normal review process. Merge existing settings instead of overwriting them. If you use different branch names, change both `branches.production` and `branches.integration` in the configuration and the matching workflow filter. Defaults are `master` and `develop`.
3. Open a new PR after installation. Janus reads the configuration at the target commit. A change to the preset in the PR itself will only affect later PRs after it merges. Minimal must use the two standalone Actions. The full workflow requires affirmative results from all five checks, including those disabled by Minimal.
4. Verify the examples below. Once the check is available, require `janus-governance` from GitHub Actions on the intended branches. Use a unique job name if another workflow already provides this check. Keep your own build and test requirements. Review changes to the caller workflow before merging.

## Try it

Use a disposable repository and a harmless file change. Close rejection cases without merging.

| Input                                                         | Minimal | Standard      | Strict |
| ------------------------------------------------------------- | ------- | ------------- | ------ |
| `feature/demo` → `develop`, title and commit `feat: add demo` | Pass    | Pass          | Pass   |
| Same PR, change only the commit subject to `add demo`         | Pass    | Warning, pass | Block  |
| Same valid commit, change only the PR title to `add demo`     | Pass    | Block         | Block  |
| `develop` → `master`                                          | Block   | Block         | Block  |

The examples cover PRs only. They do not install [rulesets](../../docs/guides/rulesets.md), protect direct pushes, or run [tag and release checks](../../README.md#call-a-reusable-workflow).
