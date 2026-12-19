# Contributing

1. Check [current work](docs/planning/STATUS.md), the [branch policy](docs/development/git-workflow.md) and overlapping changes. Fork the repository and branch from `develop`.
2. Keep changes focused. Use English for code and comments. Update the affected documentation and include at least one allowed and one rejected case for each policy change.
3. Use Node.js 24. Run `npm ci --ignore-scripts` then `npm run check`. Inspect `git diff --check` and the proposed files for credentials, generated output and unrelated edits.
4. Submit a PR to `develop` with a Conventional Commits title, e.g. `docs: explain branch naming`. Include the commands you ran, results and limitations. Use synthetic data only.

Follow [private disclosure instructions](SECURITY.md) for security issues. Contributions are provided under the [MIT license](LICENSE).
