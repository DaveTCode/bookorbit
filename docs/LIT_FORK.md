# Operating the Lit fork

**2026-12-13:** fork maintenance only. `lit` starts at the official BookOrbit `v3.12.0` commit `48148657b81194c82f5368d5b78a68339d5014cb`. No application, branding, database, image or deployment change is part of this setup. `lit` is the integration and default branch. Leave `main` as an untouched upstream mirror; never open a fork update against the parent.

**2026-12-14:** manually integrate unreleased upstream `main` through `db95b854e2d430ec2ff020acc834b2b98193466f`. This is an operator-requested exception, not a change to the stable-release-only automation below. Preserve indexed title browsing, page-first taxonomy ranking, shared page-card assembly, exact/community ratings, Lit branding and builder-platform browser compilation. Upstream story-guide marks and cover versions are enriched in batches for the returned page; CAWPILE and community ratings remain separate filter and sort fields. The five incoming database migrations include magazine series-index replacements; review and back up the target database before a separately authorized deployment. This merge does not publish an image or migrate a running database.

**2026-12-25:** manually integrate upstream `main` through `692ebcd0677545e86f9a0bdef05db8d91d550f13`, including `v3.13.0`. Keep the flat, cover-free library and taxonomy summaries. Ascending title pages now use the reader's natural title order and the matching indexed cursor. Changing the preference restarts browsing at the first page. The display title is not necessarily the title used for the cursor.

Lit already shipped `0185_taxonomy_summaries`. The upstream migrations `0185` through `0192` follow it as `0186` through `0193`, with original SQL and timestamps. Preserve that lineage in future updates. The title-order migration builds stored keys and indexes across the catalog: before a separately authorized deployment, back up the database, allow for table rewrites and schedule downtime for writes. The stable-release automation policy is unchanged.

**2026-12-25 (Lit 0.5.0):** Library and Smart Scope results share list and table controls. Keep browsing bounded to 100 stories per page, with indexed cursors for unfolded ascending library titles and page offsets for other queries. Story rows use tags and a description excerpt from the listing response, not per-story detail requests. Old grid preferences fall back to the list. This update requires no new database migration over Lit 0.4.0.

## Remotes and readiness

In a new clone of `https://github.com/DaveTCode/bookorbit.git`, run:

```sh
git remote add --no-tags upstream https://github.com/bookorbit/bookorbit.git
git remote set-url --push upstream https://upstream.invalid/push-disabled
git config remote.pushDefault origin
git fetch --no-tags upstream
git remote -v
```

`origin` must fetch and push **only** to `DaveTCode/bookorbit`; `upstream` tracks all parent branches but has no usable push URL. These settings are local to the clone (shared by its worktrees). Official stable releases are published **tags on main**, not a `release` branch. Sync does not push, replace or depend on fork tags.

On GitHub: enable Actions and Issues on the fork, allow Actions to create pull requests, keep the default token read-only, allow merge commits, and leave auto-merge off. Restrict changes to `lit` to trusted maintainers. Do not push to, open PRs against, or dispatch inherited workflows on `main` or historical tags: those refs intentionally still contain upstream's automation.

Only `lit-upstream.yml`, `lit-ci.yml` and `lit-image.yml` are active on `lit`. Original workflows (including CI's PR image publisher, release, container images, Crowdin, charts, labeler, stale and scheduled E2E) and Dependabot version updates are archived in `.github/upstream/`. New active workflows or sync policy changes in a release require human review. Keep repository security alerts separate from version-update PRs.

Run `node --test .github/lit/sync.test.mjs` for offline Git fixtures. With Git 2.38+, Node and authenticated `gh`, run `node .github/lit/sync.mjs --preview` for the live decision. Preview updates only local fetch refs, never GitHub or the worktree. At setup it must print `No update: verified integrated upstream v3.12.0` with the full SHA above. After enabling Actions, run **Lit upstream releases** on `lit` and confirm the same result and no new branch, issue, PR or image.

## Taking an upstream release

At 05:23 UTC daily, or on manual dispatch, sync reads the parent's paginated published releases, filters stable numeric `vX.Y.Z`, and fetches parent tag objects into `refs/lit-upstream/tags/*`, not `refs/tags/*`. It verifies the pinned floor, peels tags to commits, and checks upstream main and fork ancestry. A newer `main` commit on its own is never a candidate.

The oldest eligible version above the highest integrated stable release is proposed first. A clean merge gets one `sync/upstream-vX.Y.Z` branch and one PR **into `lit`**. A retry can recover a matching orphaned branch but cannot overwrite an existing one. The sync token explicitly dispatches **Lit CI** on the PR head, because its own push/PR events do not reliably start checks. An existing run is not retried daily; rerun failed/cancelled checks deliberately. Review the diff, migrations, notices and archived workflow changes. Require **Lit verification** green on the exact candidate SHA. If `lit` advanced, review/check the updated merge result before approval.

**Create a merge commit. Do not squash, rebase or cherry-pick the update.** Tag ancestry is how the next run recognizes acceptance. Delete the temporary branch after merging. Dispatch sync again to pick up the next release immediately. Closing an unmerged PR intentionally defers that version; a later cumulative release can still include its changes.

For a conflict, divergent release, unexpected active automation, or occupied branch, sync files one fork issue with the tag, SHA and reason. An open issue holds the queue without repeated write attempts; closing it without integrating defers that version. To resolve:

1. Fetch `origin/lit` and the **named upstream tag** without importing it as a local tag: `git fetch --no-tags upstream refs/tags/vX.Y.Z`. Check `git rev-parse 'FETCH_HEAD^{commit}'` against the issue SHA and inspect the release. Never resolve a tag mismatch by replacing a fork tag.
2. Inspect any existing `origin/sync/upstream-vX.Y.Z` and PR first. Use a fresh worktree/branch based on `origin/lit` if occupied; never reset or force-push someone else's branch. Merge the **verified SHA** using `git merge --no-ff <sha>`, resolve conflicts and preserve fork policy. Put new inherited automation in `.github/upstream/` rather than activating it.
3. Push only the reviewed branch to `origin`, open or update the fork PR against `lit`, and finish the human review above. If a bot PR lacks checks, inspect the head's workflows and dispatch `gh workflow run lit-ci.yml -R DaveTCode/bookorbit --ref <candidate-branch>`; verify the run SHA matches the PR. Close the conflict issue after merging. For ambiguous failures, inspect live branch, PR, issue and CI state before retrying.

## Publishing a Lit image

The 2026-12-13 Lit browse candidate is for private operator-only testing of the web UI. Build from a clean Git archive with `APP_VERSION=lit-browse-test-<full-commit-SHA>` and keep that exact source commit available on `DaveTCode/bookorbit`. Open About from the signed-in sidebar or Legal notices on the login screen and check the archive for the running revision. An unversioned local build does not offer exact source and must stay local. This candidate does not approve any public release or other client surface.

For a private local build, use `docker build --build-arg APP_VERSION=local -t lit:local .`. This does not publish. **Do not distribute a modified build or make it available to remote users until its licensing requirements are met.** Preserve [LICENSE](../LICENSE), [NOTICE](../NOTICE), [ADDITIONAL_TERMS.md](../ADDITIONAL_TERMS.md), applicable third-party notices and dated modification notices.

Before approving any exact revision, verify distinct primary branding (no BookOrbit name/logo as the fork identity), the required non-official-version statement and relevant modification date. As a non-admin user, open About/Legal in every interactive UI and verify the full required attribution, linked **Powered by BookOrbit**, license, no-warranty and redistribution notices. Verify a free, working offer there for the **complete Corresponding Source of the exact running build**, including build scripts and fork changes, not merely upstream or a moving branch. Keep that source available. A commit link, image label or this runbook alone does not satisfy the UI obligations.

Only after that work:

1. Configure the GitHub environment `lit-publication`, restrict its deployment branch to `lit`, and require a reviewer (prevent self-review where feasible). This environment gates GHCR publication, not a VM deployment.
2. Run **Lit image** manually from `lit`, supplying the full reviewed SHA and a fork version `X.Y.Z`. Check the run's commit and approve **Review deployments** for `lit-publication`. That review is the publication approval; there is no separate SHA variable to set or clear. The job rejects a requested SHA that differs from the dispatch commit before registry access. It builds the existing Dockerfile for amd64/arm64 and uses only the job token to publish `ghcr.io/davetcode/lit:lit-X.Y.Z-<full-sha>`. Allow the repository Actions access to its own GHCR package. There is no `latest`, moving branch tag, release creation, PR publisher, worker publisher or deployment.
3. Record the `ghcr.io/davetcode/lit@sha256:...` from the run summary with the commit, source offer and previous known-good digest. This workflow serializes publishers and refuses any existing tag or indeterminate registry response. Restrict other package writers: registry tags are not intrinsically immutable; the **digest** is.

## Eventual Lit-only rollout and rollback

No rollout is automated. Before a separately authorized rollout, record the digest of the image Lit is actually running, back up Lit's database and persistent data, inspect migration compatibility, and verify restore on an isolated copy.

The taxonomy migration first creates the summary tables and indexes. The migration runner then backfills both kinds from the existing memberships and installs transactional maintenance triggers before reporting success. Schedule the first migration with catalog writes paused: the backfill holds write-blocking locks on the catalog tables, but reads can continue. If interrupted, rerun the same migration command before starting the updated app. Normal imports and catalog edits maintain the summaries automatically; do not disable database triggers when importing memberships into a migrated database. Content-filtered browsing still computes exact visibility from the source books.

In the deployed `~/docker-compose.yml`, `lit-app` inherits its image from `books-app` through `<<: *bookorbit-app`. These services do not use `APP_IMAGE`. Add an explicit `image` key **only under the existing `services.lit-app` mapping**, alongside the merge key. Substitute the approved full digest and keep all other Lit settings:

```yaml
services:
  lit-app:
    <<: *bookorbit-app
    image: ghcr.io/davetcode/lit@sha256:<approved-digest>
```

Leave `books-app` and the shared anchor untouched. Before pulling anything, compare the effective images before and after the edit: only `lit-app` may change. The following prints image references, not the rest of the resolved configuration:

```sh
docker compose -f ~/docker-compose.yml config --format json | jq -r '.services | to_entries[] | "\(.key) \(.value.image)"'
```

Then run `docker compose -f ~/docker-compose.yml pull lit-app` and `docker compose -f ~/docker-compose.yml up -d --no-deps lit-app`. Check Lit's health, login and a library read. To roll back, set **that same `lit-app.image` override** to the recorded known-good image and digest, not a floating tag or the current anchor value. If migrations are not backwards compatible, stop Lit and restore its matching backup before recreating `lit-app` with `--no-deps`.
