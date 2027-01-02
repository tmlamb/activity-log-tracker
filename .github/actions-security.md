# GitHub Actions security

Treat all PRs, including same-repository agent branches, as untrusted. Keep `Test`, `Lint` and `Format` read-only and free of secrets and deployment environments. Do not use `pull_request_target` to run PR code. Only the jobs that advance the `preview` and `production` marker tags need `contents: write`; they must not check out or run project code.

## Deployment access

- **Preview:** Automatic from `main` only. Use a Developer robot that cannot publish updates to the protected production EAS channel.
- **Production:** Only version tags matching `*.*.*` can request deployment. Verify the tag and commit before approving. Only repository admins can create these tags, and no one can move or delete them.

Store `DEPLOY_EXPO_TOKEN` separately in each GitHub environment, never at repository or organization scope. Only the final EAS step receives it. GitHub approval controls when the workflow can use a token; Expo roles and channel protection control where it can publish updates.

## Releases

Publish a release from a tag matching `apps/expo/package.json` exactly (for example, `2.4.5`, not `v2.4.5`). The commit must be reachable from `main`. **Check the commit before creating the tag: version tags are immutable.**

The first deployment and major or minor version increases trigger an iOS build. Patch increases trigger an OTA update. Unchanged or older versions are skipped. After the first preview, the changes must also affect `@activity-log/expo`. Only a successful deployment advances its marker tag.
