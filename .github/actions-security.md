# Actions rollout for Activity Log Tracker

PR code, including same-repository agent branches, runs only `Test`, `Lint` and `Format` with a read-only token. Do not add inherited secrets, deployment environments, or `pull_request_target` to these checks. The deployment plan runs without credentials. Only the final EAS command receives an Expo token. Only the isolated marker-tag jobs request repository write access.

## Configure before merging

1. In **Settings → Actions → General**, choose read-only workflow permissions and disable **Allow GitHub Actions to create and approve pull requests**. Keep the existing main ruleset and required check names. Block force pushes to `agent/**`. Do not grant the delegation App workflow-write or branch-protection bypass permissions.
2. In **Settings → Environments**, create `preview` and reuse `production`. Configure **Selected branches and tags** before merging. Preserve the existing Sentry secrets in `production`. The new policy applies to all jobs using that environment, including jobs that use Sentry. Check for other consumers before replacing the existing `main`, `preview` and `production` branch rules with the tag rule below.

   | Environment  | Allowed source     | Review                                                                               |
   | ------------ | ------------------ | ------------------------------------------------------------------------------------ |
   | `preview`    | Branch `main` only | Automatic if preview credentials cannot publish production; otherwise require review |
   | `production` | Tags `*.*.*` only  | Require a trusted reviewer; disable administrator bypass                             |

   Use a tag ruleset to restrict creation of version tags to trusted release maintainers and prohibit moving or deleting them. The pattern is not a version validator. Review the tag and commit before approval. Only enable prevention of self-review if a second reviewer is available.

3. Set `DEPLOY_EXPO_TOKEN` **only at environment scope**. Use separate least-privileged Expo credentials where possible. Separate GitHub environments do not themselves limit what an Expo account can publish. GitHub cannot reveal the old secret value. Use a password manager or issue new tokens, then enter them locally at the prompts:

   ```sh
   gh secret set DEPLOY_EXPO_TOKEN --env preview
   gh secret set DEPLOY_EXPO_TOKEN --env production
   ```

   Do not create an organization or repository secret of this name. Missing environment credentials deliberately stop publication instead of falling back to the old `EXPO_TOKEN`.

## Verify before enabling automated pushes

- Merge via the protected main branch. Preview requires a version increase and a change affecting `@activity-log/expo`. The first deployment builds; patch versions use iOS OTA updates, minor/major versions build iOS, and repeated or older versions are skipped.
- Release by publishing an existing version tag matching `apps/expo/package.json`, e.g. `2.4.5`, not `v2.4.5`. The tagged commit must be reachable from `main`. The release workflow does not create additional version tags. Only a successful publication advances the corresponding `preview` or `production` marker.
- Check the first preview deployment and production approval gate. Remove the legacy repository `EXPO_TOKEN` after checking other consumers, and revoke the superseded credential. Older workflow revisions may still reference it. Verify the App installation targets this repository before enabling delegation.
