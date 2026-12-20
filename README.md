# Janus

[简体中文](README.zh-CN.md) · [Design and roadmap](docs/README.md) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)

Janus is a toolkit for sharing GitHub branch and tag policies across repositories. Its first release will pair importable rulesets with reusable Actions. Janus will use the same policies it publishes.

**J02 · Configuration.** The internal `@janus/config` package defines configuration types. The [v1 JSON Schema](schemas/janus.schema.json) describes the repository file. YAML loading is still pending. `@janus/core` runs and aggregates rules. `@janus/reporter` renders console and Markdown reports from the same results. Ruleset JSON and callable governance workflows are planned for J06–J07. There is no published Action to install yet.

## Run locally

Use Node.js 24 and npm. From the repository root:

```sh
npm ci --ignore-scripts
npm run check
```

The checks run ESLint, Prettier, TypeScript, Vitest with coverage, and the workspace build. Run `npm test` to repeat just the tests. No GitHub credentials are required.

## Preview a report

After building, run this example in a Node.js ES module from the workspace root.

```js
import { renderReports } from '@janus/reporter';

const report = renderReports([{ id: 'JANUS-PR-001', status: 'passed' }]);
process.stdout.write(report.consoleText);
```

Use `report.markdown` for a Markdown summary and `report.summary.canProceed` for the gate decision. The renderer returns text without writing files or posting to GitHub.

Reports default to English (`en`). Pass `'zh-CN'` as the second argument to `renderReports` for Simplified Chinese. The summary, rule IDs and error codes stay the same.

For a `JanusError` raised before results are available, import `formatDiagnostic` from `@janus/reporter` and call `formatDiagnostic(error.code, 'en')`. Keep the check blocked and display the error code alongside the returned text.

## Choose a contribution

Read the [task list](docs/planning/TASKS.md). Start a branch such as `docs/getting-started` from `develop` in your fork and submit a PR to `develop`. Only same-repository release and hotfix branches may target `master`.

[MIT License](LICENSE) · [Changelog](CHANGELOG.md)
