import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const manifest = "apps/expo/package.json";

function parseVersion(version) {
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error("Expected a numeric major.minor.patch app version");
  }
  return version.split(".").map(BigInt);
}

export function operation(current, previous) {
  const next = parseVersion(current);
  if (previous === undefined) return "build";
  const last = parseVersion(previous);
  for (let i = 0; i < next.length; i++) {
    if (next[i] < last[i]) return "none";
    if (next[i] > last[i]) return i === 2 ? "update" : "build";
  }
  return "none";
}

export function plan(event, ref, current, run) {
  const production = event === "release";
  if (production) {
    if (ref !== `refs/tags/${current}`) {
      throw new Error("Release tag must match the app version");
    }
  } else if (event !== "push" || ref !== "refs/heads/main") {
    throw new Error("Unexpected deployment source");
  }

  const marker = production ? "production" : "preview";
  if (!run("git", "tag", "--list", marker).trim()) {
    return operation(current, undefined);
  }
  const previous = JSON.parse(
    run("git", "show", `refs/tags/${marker}:${manifest}`),
  );
  if (typeof previous.version !== "string") {
    throw new Error("Invalid deployment marker");
  }
  const result = operation(current, previous.version);
  if (!production && result !== "none") {
    const changes = JSON.parse(
      run(
        "pnpm",
        "run",
        "--silent",
        "build",
        "--filter=...[preview]",
        "--dry-run=json",
      ),
    );
    if (!Array.isArray(changes.packages)) {
      throw new Error("Invalid Turbo changeset");
    }
    if (!changes.packages.includes("@activity-log/expo")) return "none";
  }
  return result;
}

if (import.meta.main) {
  const result = plan(
    process.env.GITHUB_EVENT_NAME,
    process.env.GITHUB_REF,
    JSON.parse(readFileSync(manifest, "utf8")).version,
    (command, ...args) =>
      execFileSync(command, args, {
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      }),
  );
  appendFileSync(process.env.GITHUB_OUTPUT, `operation=${result}\n`);
}
