# Changelog

## Unreleased

### Added

- Validate branch names, pull request sources and titles, commit messages, files, versions, annotated tags and release readiness. Reports are available in English and Simplified Chinese.
- Configure repositories with the v1 schema and Minimal, Standard or Strict presets. See the [pull request examples](examples/pull-request/README.md).
- Run eight standalone JavaScript Actions or call reusable workflows for pull requests, tags and releases. The Actions include [third-party notices](THIRD_PARTY_NOTICES.md).
- Generate and verify nine rulesets each for personal and organization repositories. The [import guide](docs/guides/rulesets.md) covers activation and recovery. Generated rulesets are disabled by default.
- Run the Node.js 24 workspace checks, build and offline integration tests with `npm run check`.
