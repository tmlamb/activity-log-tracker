import assert from "node:assert/strict";
import test from "node:test";

import { operation, plan } from "./deployment.mjs";

test("first release, major and minor versions build; patches update", () => {
  assert.equal(operation("1.0.0", undefined), "build");
  assert.equal(operation("3.0.0", "2.9.9"), "build");
  assert.equal(operation("2.10.0", "2.9.9"), "build");
  assert.equal(operation("2.4.5", "2.4.4"), "update");
});

test("do not publish repeated or older versions", () => {
  for (const current of ["2.4.5", "2.4.4", "2.3.99", "1.99.99"]) {
    assert.equal(operation(current, "2.4.5"), "none");
  }
});

test("reject malformed versions and unexpected events or refs", () => {
  assert.throws(() => operation("1.0.0-beta", undefined));
  assert.throws(() => operation("1.0.0", "broken"));
  for (const [event, ref] of [
    ["pull_request", "refs/heads/main"],
    ["push", "refs/heads/agent/test"],
    ["release", "refs/tags/2.4.4"],
    ["release", "refs/heads/2.4.5"],
  ]) {
    assert.throws(() => plan(event, ref, "2.4.5"), /source|tag/);
  }
});

test("matching preview version skips publication without running Turbo", () => {
  const version = "2.4.5";
  const run = (command, ...args) => {
    assert.equal(command, "git");
    if (args[0] === "tag") {
      assert.deepEqual(args, ["tag", "--list", "preview"]);
      return "preview";
    }
    assert.deepEqual(args, ["show", "refs/tags/preview:apps/expo/package.json"]);
    return JSON.stringify({ version });
  };
  assert.equal(plan("push", "refs/heads/main", version, run), "none");
});

test("preview requires Expo changes; production does not depend on preview", () => {
  const runner = (packages) => (command, arg, ref) => {
    if (command === "pnpm") return JSON.stringify({ packages });
    if (arg === "tag") return "marker";
    assert.match(
      ref,
      /^refs\/tags\/(preview|production):apps\/expo\/package.json$/,
    );
    return JSON.stringify({ version: "2.4.4" });
  };
  const preview = (packages) =>
    plan("push", "refs/heads/main", "2.4.5", runner(packages));
  assert.equal(preview(["@activity-log/ui"]), "none");
  assert.equal(preview(["@activity-log/expo"]), "update");
  assert.throws(() => preview(null), /changeset/);
  assert.equal(
    plan("release", "refs/tags/2.4.5", "2.4.5", runner([])),
    "update",
  );
});

test("missing marker bootstraps a build, but Git errors stop the workflow", () => {
  const preview = (run) => plan("push", "refs/heads/main", "2.4.5", run);
  const failedGit = () => {
    throw new Error("Git failed");
  };
  assert.equal(
    preview(() => ""),
    "build",
  );
  assert.throws(() => preview(failedGit), /Git failed/);
  assert.throws(() => preview(() => "{}"), /marker/);
});
