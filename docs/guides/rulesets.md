# Import Janus repository rulesets

[简体中文](rulesets.zh-CN.md) · [Actions setup](../../README.md#call-a-reusable-workflow)

Choose **one** set of nine files for the target repository. Both sets shipped here are disabled and assign the named roles to Vestigor. Review every identity before enabling anything. These are repository rules, including when the owner is an organization.

| Repository owner | Files                                       | Authorized users                                                                        |
| ---------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- |
| Personal account | [personal](../../rulesets/personal)         | The account owner handles all three roles.                                              |
| Organization     | [organization](../../rulesets/organization) | Assign each role to a verified individual owner with the appropriate repository access. |

## 1. Try the offline example

Use a separate Janus checkout with Node.js 24 and npm. The example uses synthetic IDs and never writes to GitHub.

```sh
npm ci --ignore-scripts
npx --no-install vitest run tests/integration/ruleset-example.test.ts
```

The test reads [branch and tag settings](../../examples/rulesets/janus.yml) and [sample bindings](../../examples/rulesets/ruleset-bindings.yml). It checks a production branch called `stable`, tags starting with `rel-` and two organization owners. One owner merges PRs and the other manages release branches and creates tags. Never deploy the sample IDs.

## 2. Prepare the target

1. Verify access to [GitHub repository rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository). Record existing rules, bypass lists, required checks and a recovery contact with permission to edit rules. Create both long-lived branches before restricting creation.
2. In your Janus checkout, edit [the policy input](../../.github/janus.yml) to match the target's trusted configuration. Enable all eight groups with Standard or Strict. Match the PR triggers, source validation, job names, tag filters and release variables in your caller workflows. The example's `stable` branch requires `janus-branch-policy-stable`. File names such as `protect-master.json` remain fixed.
3. Verify the target branch check, `janus-governance` and `janus-quality` on a valid PR for each branch. Calling a reusable workflow alone does not provide all three check names. Use [Janus CI](../../.github/workflows/ci.yml) as a reference. Do not require a check until the expected app has reported it.
4. Edit [the bindings](../../configs/ruleset-bindings.yml). Both sections must be valid. Verify each login and numeric user ID against the [user record](https://docs.github.com/en/rest/users/users#get-a-user) and confirm ownership separately. Set `actionsAppId` from the trusted check run's `app.id`. Never substitute a run or installation ID. Use logins without `@` for `roles.merge`, `roles.release` and `roles.tag`.

## 3. Generate and inspect

```sh
npm run generate:rulesets
npm run check:rulesets
git diff -- rulesets
git status --short -- rulesets
```

Both folders are regenerated locally. Repeating generation should report zero changes. The check compares files to the current inputs. It cannot verify live membership or repository permissions. Review the inputs and generated differences together. Fix the source of any mismatch before regenerating.

## 4. Import and activate

Open **Settings → Rules → Rulesets → New ruleset → Import a ruleset**. [Import one JSON file at a time](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository#importing-a-ruleset). Keep enforcement disabled while reviewing each entry. For an existing rule with the same purpose, compare and update it in place to avoid duplicate restrictions.

| Files                                                  | What to verify                                                                                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `protect-master`, `protect-develop`                    | Require PRs, resolved discussions and the three matching checks. Production requires an up-to-date branch and merge commits. Integration also allows squash.        |
| `restrict-branch-names`, `restrict-tag-names`          | Restrict creation except for single-level short-lived branches and tags matching the chosen prefix. Existing long-lived branches stay protected against recreation. |
| `protect-release-history`, `protect-tag-history`       | Block forced updates to release and hotfix branches. Block updates and deletion of version tags.                                                                    |
| `restrict-release-management`, `restrict-tag-creation` | **Always allow** only the named release manager or tag creator for that rule.                                                                                       |
| `restrict-merge`                                       | **For pull requests only** for the named merger. Restrict updates on both long-lived branches. Enable this rule last.                                               |

Keep the other six bypass lists empty. Reopen each saved rule and verify that GitHub resolved the expected users, app and targets. Stop if an identity is missing, the mode is wrong or GitHub does not support an option. Never substitute an administrator role or `Exempt`. Activate the protections first, then the creation and management restrictions. Do not remove existing protections to test an import.

## 5. Verify and recover

Check that a normal task PR into integration passes and a direct integration-to-production PR fails. Never merge a negative test. For an authorized merge, bypass only the update restriction in `restrict-merge` after all other requirements pass. In **Rule Insights**, filter by branch, actor and time, then expand the bypass record. Save the PR link, commit and affected rule. Use a disposable test repository for direct pushes or tag operations.

If a valid PR is blocked, compare its check names, sources, user and targets with the saved settings. Have an authorized maintainer restore the last known working settings for the affected rule and repeat both tests. Keep version tags and unrelated protections intact.
