import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const fork = "DaveTCode/bookorbit";
const parent = "bookorbit/bookorbit";
const baseline = { tag: "v3.12.0", sha: "48148657b81194c82f5368d5b78a68339d5014cb" };
const stable = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const versions = new Intl.Collator("en", { numeric: true });
const privateRefs = "refs/lit-upstream";
const policyPaths = [".github/workflows", ".github/dependabot.yml", ".github/dependabot.yaml", ".github/lit"];

function command(cwd, bin, args, allowed = [0]) {
  const { status, stdout, stderr, error } = spawnSync(bin, args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (error) throw error;
  if (!allowed.includes(status)) throw new Error(`${bin} ${args[0]} failed (${status}): ${stderr.trim()}`);
  return { status, text: stdout.trim() };
}

function git(cwd, ...args) {
  return command(cwd, "git", args).text;
}

function ancestor(cwd, older, newer) {
  return command(cwd, "git", ["merge-base", "--is-ancestor", older, newer], [0, 1]).status === 0;
}

export function pendingReleases(cwd, releases, base, floor = baseline) {
  const tags = releases
    .filter((r) => !r.draft && !r.prerelease && stable.test(r.tag_name) && versions.compare(r.tag_name, floor.tag) >= 0)
    .map((r) => r.tag_name)
    .sort(versions.compare);
  const commit = (tag) => git(cwd, "rev-parse", "--verify", `${privateRefs}/tags/${tag}^{commit}`);
  if (tags[0] !== floor.tag || commit(floor.tag) !== floor.sha || !ancestor(cwd, floor.sha, base)) {
    throw new Error(`Official ${floor.tag} or the fork baseline no longer matches ${floor.sha}. Investigate before syncing.`);
  }
  const main = `${privateRefs}/main`;
  let integrated = floor;
  const pending = [];
  for (const tag of tags) {
    const sha = commit(tag);
    if (!ancestor(cwd, sha, main)) throw new Error(`Official ${tag} (${sha}) is not on upstream main.`);
    if (ancestor(cwd, sha, base)) {
      integrated = { tag, sha };
      pending.length = 0; // Never propose a lower version, including a late backport.
    } else {
      pending.push({ tag, sha });
    }
  }
  return { integrated, pending };
}

export function mergePlan(cwd, base, release) {
  // Compute a real merge without checking out or executing anything from the release.
  const merged = command(cwd, "git", ["merge-tree", "--write-tree", "--name-only", "--no-messages", base, release], [0, 1]);
  const [tree, ...paths] = merged.text.split(/\r?\n/);
  if (merged.status === 1) return { blocked: `Conflicting paths:\n\n${paths.join("\n").slice(0, 4000)}` };
  const activeChanges = git(cwd, "diff", "--name-only", base, tree, "--", ...policyPaths);
  if (activeChanges) return { blocked: `Fork automation requires human review:\n\n${activeChanges}` };
  return { tree };
}

function gh(...args) {
  return command(".", "gh", args).text;
}

function api(path, ...args) {
  return gh("api", "--hostname", "github.com", path, ...args);
}

function pages(path, filter) {
  const rows = api(path, "--paginate", "--jq", `.[] | ${filter} | @json`);
  return rows ? rows.split(/\r?\n/).map((row) => JSON.parse(row)) : [];
}

export function forgeFor(cwd, apply) {
  const repo = `repos/${fork}`;
  const mutation = (label, action) => {
    if (!apply) return console.log(`Preview: ${label}`);
    return action();
  };
  return {
    prs(branch) {
      return JSON.parse(api(`${repo}/pulls?state=all&base=lit&head=DaveTCode:${branch}`));
    },
    issue(marker) {
      return pages(
        `${repo}/issues?state=all&creator=github-actions%5Bbot%5D&per_page=100`,
        `select(.pull_request == null and ((.body // "") | startswith("${marker}"))) | {number,state}`,
      )[0];
    },
    block(tag, sha, marker, reason) {
      const body = `${marker}\nOfficial ${parent} ${tag}: \`${sha}\`.\n\n${reason}\n\nSee docs/LIT_FORK.md for manual resolution. No branch was overwritten.`;
      return mutation(`report ${tag}: ${reason}`, () =>
        console.log(api(`${repo}/issues`, "-f", `title=Lit upstream ${tag} needs attention`, "-f", `body=${body}`, "--jq", ".html_url")),
      );
    },
    head(branch) {
      return git(cwd, "ls-remote", "--heads", "origin", `refs/heads/${branch}`).split(/\s+/)[0];
    },
    fetchHead(branch) {
      git(cwd, "fetch", "--no-tags", "origin", `refs/heads/${branch}`);
      return git(cwd, "rev-parse", "FETCH_HEAD");
    },
    createBranch(branch, base, sha, tag, tree) {
      return mutation(`create ${branch}`, () => {
        const head = git(
          cwd,
          "-c",
          "user.name=github-actions[bot]",
          "-c",
          "user.email=41898282+github-actions[bot]@users.noreply.github.com",
          "commit-tree",
          tree,
          "-p",
          base,
          "-p",
          sha,
          "-m",
          `chore: integrate upstream ${tag}`,
        );
        const ref = `refs/heads/${branch}`;
        // Empty expected value is a create-only compare-and-swap, even if a concurrent push would fast-forward.
        git(cwd, "push", "--no-follow-tags", `--force-with-lease=${ref}:`, "origin", `${head}:${ref}`);
        return head;
      });
    },
    open(branch, tag, sha) {
      const body = `Official release: https://github.com/${parent}/releases/tag/${tag}\nVerified commit: \`${sha}\`.\n\nReview the diff, licensing and Lit CI. Merge with a merge commit (not squash/rebase). No release, image or deployment is triggered.`;
      return mutation(`open PR ${branch} -> lit`, () =>
        console.log(
          api(
            `${repo}/pulls`,
            "-f",
            `head=${branch}`,
            "-f",
            "base=lit",
            "-f",
            `title=chore: integrate upstream ${tag}`,
            "-f",
            `body=${body}`,
            "--jq",
            ".html_url",
          ),
        ),
      );
    },
    check(branch, head) {
      // The token's push/PR events are not a reliable CI trigger. Dispatch on the PR head, not lit.
      if (
        head &&
        JSON.parse(api(`${repo}/actions/workflows/lit-ci.yml/runs?event=workflow_dispatch&head_sha=${head}&branch=${branch}&per_page=1`)).total_count
      )
        return;
      return mutation(`dispatch Lit CI on ${branch}`, () => api(`${repo}/actions/workflows/lit-ci.yml/dispatches`, "-f", `ref=${branch}`));
    },
  };
}

export function prepare(cwd, base, { integrated, pending }, forge) {
  for (const { tag, sha } of pending) {
    const branch = `sync/upstream-${tag}`;
    const marker = `<!-- lit-upstream-sync:${tag} -->`;
    const prs = forge.prs(branch);
    const open = prs.find((pr) => pr.state === "open");
    if (open) {
      console.log(`Awaiting review: ${open.html_url}`);
      if (open.user.login === "github-actions[bot]") {
        const head = forge.fetchHead(branch);
        if (head === open.head.sha && !git(cwd, "diff", "--name-only", base, head, "--", ".github/workflows")) forge.check(branch, head);
      }
      return;
    }
    if (prs.some((pr) => pr.merged_at))
      throw new Error(`${tag} PR was merged without release ancestry. Restore the verified merge history manually.`);
    if (prs.length) continue; // Closing without merging deliberately defers this release.
    const issue = forge.issue(marker);
    if (issue?.state === "closed") continue;
    if (issue) return console.log(`Held: ${tag} already reported in fork issue #${issue.number}.`);
    const block = (reason) => forge.block(tag, sha, marker, reason);
    if (!ancestor(cwd, integrated.sha, sha)) return block(`Not a descendant of integrated ${integrated.tag} (${integrated.sha}).`);
    const plan = mergePlan(cwd, base, sha);
    if (plan.blocked) return block(plan.blocked);
    let head = forge.head(branch);
    if (head) {
      // Recover a push followed by a failed PR creation, but do not adopt an unrelated or edited branch.
      if (forge.fetchHead(branch) !== head || git(cwd, "show", "-s", "--format=%P %T", head) !== `${base} ${sha} ${plan.tree}`) {
        return block(`Branch ${branch} already exists at ${head} and is not the expected merge. Inspect it before opening a PR.`);
      }
    } else {
      head = forge.createBranch(branch, base, sha, tag, plan.tree);
    }
    forge.open(branch, tag, sha);
    forge.check(branch, head);
    return;
  }
  console.log(`No update: verified integrated upstream ${integrated.tag} at ${integrated.sha}. No eligible pending releases.`);
}

function main(mode) {
  if (mode !== "--preview" && mode !== "--apply") throw new Error("Specify --preview or --apply.");
  const cwd = ".";
  const metadata = JSON.parse(api(`repos/${fork}`));
  if (metadata.full_name !== fork || metadata.parent?.full_name !== parent || metadata.default_branch !== "lit")
    throw new Error("Unexpected GitHub fork, parent or default branch.");
  for (const args of [["--all"], ["--push", "--all"]]) {
    if (git(cwd, "remote", "get-url", ...args, "origin").replace(/\.git$/, "") !== `https://github.com/${fork}`)
      throw new Error("Unexpected origin URL.");
  }
  const apply = mode === "--apply";
  if (apply && (process.env.GITHUB_REPOSITORY !== fork || process.env.GITHUB_REF !== "refs/heads/lit" || process.env.GITHUB_ACTIONS !== "true")) {
    throw new Error("Writes require the fork workflow on lit.");
  }
  git(cwd, "fetch", "--no-tags", "origin", "refs/heads/lit:refs/remotes/origin/lit");
  const base = git(cwd, "rev-parse", "refs/remotes/origin/lit");
  if (apply && (base !== process.env.GITHUB_SHA || base !== git(cwd, "rev-parse", "HEAD")))
    throw new Error("lit advanced. Run from the current revision.");
  git(
    cwd,
    "fetch",
    "--prune",
    "--no-tags",
    `https://github.com/${parent}.git`,
    `refs/heads/main:${privateRefs}/main`,
    `refs/tags/v*:${privateRefs}/tags/v*`,
  );
  const releases = pages(`repos/${parent}/releases?per_page=100`, "{draft,prerelease,tag_name}");
  prepare(cwd, base, pendingReleases(cwd, releases, base), forgeFor(cwd, apply));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2]);
