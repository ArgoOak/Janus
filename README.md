# Janus

[简体中文](README.zh-CN.md) · [Design and roadmap](docs/README.md) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)

Janus is a toolkit for sharing GitHub branch and tag policies across repositories. Its first release will pair importable rulesets with reusable Actions. Janus will use the same policies it publishes.

**J01 · Core infrastructure.** The internal `@janus/core` package defines normalized inputs and identifies the source of a pull request by repository ID. You can build and test it locally. Ruleset JSON and callable governance workflows are planned for J06–J07. There is no published Action to install yet.

## Run locally

Use Node.js 24 and npm. From the repository root:

```sh
npm ci --ignore-scripts
npm run check
```

The checks run ESLint, Prettier, TypeScript, Vitest with coverage, and the workspace build. Run `npm test` to repeat just the tests. No GitHub credentials are required.

## Choose a contribution

Read the [task list](docs/planning/TASKS.md). Start a branch such as `docs/getting-started` from `develop` in your fork and submit a PR to `develop`. Only same-repository release and hotfix branches may target `master`.

[MIT License](LICENSE) · [Changelog](CHANGELOG.md)
