- For most tasks, check for other similar code and try to follow the conventions used in this app so that things stay consistent.
- If you are working on a task and see similar code that has a bug or code smell, don't repeat the mistake, but check with operator before making an improvement.
- Before completing a code change, run the affected package's lint, format check, typecheck, and tests. Report the exact commands and any failures.

## App versioning

For changes that ship to users, bump `version` in `apps/expo/package.json` once per PR, relative to the latest `main`. Expo uses `major.minor` as the runtime version.

- **Patch** (`2.4.5` → `2.4.6`) for OTA-compatible changes that run on the existing native binary, such as JavaScript, TypeScript, UI, or asset changes.
- **Minor** (`2.4.5` → `2.5.0`) if any change requires a new native build. Reset the patch to zero. Examples include upgrading to a new Expo SDK major version, adding a native module, or changing native permissions or config plugins.
- Skip the bump for changes that do not affect the shipped app, such as documentation, tests, or CI-only changes.
