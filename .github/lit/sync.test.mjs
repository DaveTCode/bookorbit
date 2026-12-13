import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { forgeFor, mergePlan, pendingReleases, prepare } from "./sync.mjs";

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "lit-sync-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "lit");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "commit.gpgsign", "false");
  const commit = (file, content) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), `${content}\n`);
    git("add", "--", file);
    git("commit", "-qm", content);
    return git("rev-parse", "HEAD");
  };
  const floor = { tag: "v3.9.0", sha: commit("shared", "baseline") };
  git("update-ref", `refs/lit-upstream/tags/${floor.tag}`, floor.sha);
  git("branch", "official");
  const base = commit("shared", "fork-only change");
  git("switch", "official");
  return { cwd, git, commit, base, floor };
}

test("only published stable tags; peel authoritative refs, respect numeric order and never downgrade", (t) => {
  const { cwd, git, commit, base, floor } = fixture(t);
  const next = commit("upstream", "next");
  git("tag", "-a", "annotated", "-m", "official release");
  git("update-ref", "refs/lit-upstream/tags/v3.10.0", git("rev-parse", "annotated"));
  git("tag", "v3.10.0", base); // A conflicting fork tag is neither trusted nor replaced.
  const later = commit("upstream", "later");
  git("update-ref", "refs/lit-upstream/tags/v3.11.0", later);
  git("update-ref", "refs/lit-upstream/main", later);
  const releases = [
    { tag_name: "v3.11.0" },
    { tag_name: "v3.12.0", draft: true },
    { tag_name: "v3.10.0" },
    { tag_name: "v3.12.1", prerelease: true },
    { tag_name: "v4.0.0-beta.1" },
    { tag_name: floor.tag },
  ];
  assert.deepEqual(pendingReleases(cwd, releases, base, floor), {
    integrated: floor,
    pending: [
      { tag: "v3.10.0", sha: next },
      { tag: "v3.11.0", sha: later },
    ],
  });
  git("switch", "lit");
  git("merge", "--no-ff", "-qm", "accepted update", later);
  const current = pendingReleases(cwd, releases, "HEAD", floor);
  assert.deepEqual(current, { integrated: { tag: "v3.11.0", sha: later }, pending: [] });
  prepare(cwd, "HEAD", current, {}); // A verified no-op must not even consult the forge.
  assert.equal(git("rev-parse", "v3.10.0"), base);
  git("update-ref", "refs/lit-upstream/main", floor.sha);
  assert.throws(() => pendingReleases(cwd, releases, base, floor), /not on upstream main/);
});

test("report a merge conflict once, preserve both sides, and isolate newly active automation", (t) => {
  const { cwd, git, commit, base, floor } = fixture(t);
  const sha = commit("shared", "incompatible change");
  const queue = { integrated: floor, pending: [{ tag: "v3.10.0", sha }] };
  const reports = [];
  const forge = { prs: () => [], issue: () => (reports.length ? { state: "open", number: 1 } : undefined), block: (...args) => reports.push(args) };
  prepare(cwd, base, queue, forge);
  prepare(cwd, base, queue, forge);
  assert.equal(reports.length, 1);
  assert.match(reports[0][3], /Conflicting paths:[\s\S]*shared/);
  assert.equal(git("rev-parse", "lit"), base);
  assert.equal(git("rev-parse", "HEAD"), sha);
  git("switch", "-c", "new-workflow", floor.sha);
  const active = commit(".github/workflows/new.yml", "name: new");
  assert.match(mergePlan(cwd, base, active).blocked, /automation requires human review:[\s\S]*new\.yml/);
});

test("create one real merge ref, resume after a failed PR write, and refuse a human-owned ref", (t) => {
  const { cwd, git, commit, base, floor } = fixture(t);
  const next = commit("upstream", "first release");
  const later = commit("upstream", "second release");
  const queue = {
    integrated: floor,
    pending: [
      { tag: "v3.10.0", sha: next },
      { tag: "v3.11.0", sha: later },
    ],
  };
  git("init", "--bare", "-q", "fork.git");
  git("remote", "add", "origin", join(cwd, "fork.git"));
  const branch = "sync/upstream-v3.10.0";
  const actual = forgeFor(cwd, true);
  const forge = {
    ...actual,
    prs: () => [],
    issue: () => undefined,
    open: () => {
      throw new Error("injected PR failure");
    },
  };
  assert.throws(() => prepare(cwd, base, queue, forge), /injected PR failure/);
  const head = actual.fetchHead(branch);
  assert.equal(git("show", "-s", "--format=%P", head), `${base} ${next}`);
  assert.equal(actual.head("sync/upstream-v3.11.0"), "");
  const events = [];
  forge.open = (name) => events.push(["PR", name]);
  forge.check = (name, sha) => events.push(["CI", name, sha]);
  prepare(cwd, base, queue, forge);
  assert.deepEqual(events, [
    ["PR", branch],
    ["CI", branch, head],
  ]);
  forge.prs = () => [{ state: "open", html_url: "existing PR", user: { login: "github-actions[bot]" }, head: { sha: head } }];
  prepare(cwd, base, queue, forge);
  assert.deepEqual(events.slice(2), [["CI", branch, head]]);
  git("push", "origin", `${base}:refs/heads/sync/upstream-v3.11.0`);
  forge.prs = (name) => (name === branch ? [{ state: "closed", merged_at: null }] : []);
  forge.block = (_tag, _sha, _marker, reason) => events.push(["blocked", reason]);
  prepare(cwd, base, queue, forge);
  assert.match(events.at(-1)[1], /already exists/);
  const { tree } = mergePlan(cwd, base, later);
  assert.throws(() => actual.createBranch("sync/upstream-v3.11.0", base, later, "v3.11.0", tree), /git push failed/);
  assert.equal(actual.head("sync/upstream-v3.11.0"), base);
});
