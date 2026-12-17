# Fork sync

`BeytullahCengiz88/nexcode` is a fork of [pingdotgg/t3code](https://github.com/pingdotgg/t3code).
The [`Sync fork with upstream`](../.github/workflows/sync-upstream.yml) workflow keeps this fork's `main` up to date with upstream `main`.

## What it does

1. Checks out `main` with full history and fetches `pingdotgg/t3code` `main`.
2. If `main` already contains upstream, logs "Nothing to sync" and succeeds.
3. Otherwise fast-forwards `main`, or creates a merge commit if `main` has its own commits (such as this workflow), and pushes to `origin main`.
4. If the merge conflicts, it aborts the merge, pushes nothing, lists the conflicting files in the job summary, and fails.

Runs never overlap, and the job only runs in this repository (not in forks of the fork or upstream).

## When it runs

- Daily at 03:00 UTC (`cron: "0 3 * * *"`). GitHub may start scheduled runs late under load.
- On demand: **Actions > Sync fork with upstream > Run workflow** (on `main`), or `gh workflow run sync-upstream.yml -R BeytullahCengiz88/nexcode`.

## Enabling it

1. **Enable Actions on the fork.** GitHub disables workflows on new forks. Open the **Actions** tab and click **I understand my workflows, go ahead and enable them**.
2. **Enable the schedule.** GitHub turns off scheduled workflows on forks until you enable them. Open **Actions > Sync fork with upstream** and click **Enable workflow** if a banner appears. GitHub can also turn off schedules in public repositories after 60 days without activity. If runs stop, enable the workflow again in the same place.
3. **Workflow permissions.** The job asks for `contents: write` itself, so the **Settings > Actions > General > Workflow permissions** default (read) is usually enough. If runs fail with `Permission ... denied to github-actions[bot]`, set it to **Read and write permissions**.
4. **Branch protection.** If `main` has a ruleset or branch protection that blocks direct pushes, allow the sync token to bypass it, or the push will be rejected.

## Workflow file changes need a stronger token

GitHub rejects any push that adds or changes a file under `.github/workflows` unless the token has the `workflows` permission. `GITHUB_TOKEN` can never have it, whatever the `permissions:` block says. The merge-upstream REST API (`POST /repos/{owner}/{repo}/merge-upstream`, which `gh repo sync` uses) runs the same check and returns HTTP 422, so it doesn't avoid the problem.

Upstream edits its workflows often. On those days a sync that uses only `GITHUB_TOKEN` fails with `refusing to allow a GitHub App to create or update workflow`. The job summary then lists the changed workflow files, and nothing is pushed. Fix it in one of two ways:

- **One-off:** click **Sync fork > Update branch** on the repository page. The next run then succeeds until upstream changes a workflow again.
- **Permanent:** create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for this repository only, with **Contents: Read and write** and **Workflows: Read and write**. Save it as the repository secret `UPSTREAM_SYNC_TOKEN` (**Settings > Secrets and variables > Actions**). The workflow uses the token when it's set and falls back to `GITHUB_TOKEN` otherwise. Fine-grained tokens expire, so renew this one before its expiry date.

## Upstream workflows run in the fork

Syncing brings in every upstream workflow under `.github/workflows`. With Actions enabled, the ones triggered by schedules, pull requests, issues, or `workflow_dispatch` can run here. Most deploy and release jobs fail without upstream's secrets. Pushes made with `GITHUB_TOKEN` don't trigger other workflows, but pushes made with `UPSTREAM_SYNC_TOKEN` do trigger the `push` workflows on `main` (for example CI). To quiet a workflow you don't want, disable it under **Actions > _workflow_ > ... > Disable workflow**. Editing the file instead would cause merge conflicts on later syncs.
