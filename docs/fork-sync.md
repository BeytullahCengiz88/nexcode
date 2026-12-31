# Fork sync with upstream

This fork (`BeytullahCengiz88/nexcode`) keeps its `main` branch in step with [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) using [`.github/workflows/sync-upstream.yml`](../.github/workflows/sync-upstream.yml). It pushes straight to `main`. It does not open a pull request and needs no manual merge.

## What it does

1. Checks out the fork's `main` with full history and fetches upstream `main`.
2. If `main` already contains upstream, it logs "Already up to date" and finishes successfully.
3. If `main` has no commits of its own since the last sync, it fast-forwards to upstream. Otherwise it merges `upstream/main` into `main` with a merge commit by `github-actions[bot]`.
4. Pushes `main` to the fork.
5. Writes a short summary on the run page: the token used, the commits before and after, how many commits came in, and what happened.

If the merge conflicts, the workflow aborts the merge, pushes nothing, lists the conflicting files in the summary, and fails. Resolve the conflict locally:

```sh
git checkout main
git pull
git fetch https://github.com/pingdotgg/t3code.git main
git merge FETCH_HEAD   # resolve, then commit
git push origin main
```

## When it runs

- Every day at 03:00 UTC (`cron: "0 3 * * *"`). GitHub can start scheduled runs late when it is busy.
- Manually: **Actions → Sync upstream → Run workflow** on `main`, or `gh workflow run sync-upstream.yml -R BeytullahCengiz88/nexcode`.

The job only runs in `BeytullahCengiz88/nexcode`, so forks of this fork don't sync. Runs never overlap.

## Enabling it

1. **Turn on Actions for the fork.** GitHub disables workflows on new forks. Open the **Actions** tab and click **I understand my workflows, go ahead and enable them**.
2. **Turn on the scheduled workflow.** GitHub may also disable scheduled workflows on forks, and it disables them in public repositories with no activity for 60 days. If **Sync upstream** says it is disabled, open it in the Actions tab and click **Enable workflow**.
3. **Allow writes.** In **Settings → Actions → General → Workflow permissions**, choose **Read and write permissions**. The workflow asks for `contents: write`, but an organization or repository setting that restricts it to read-only wins.
4. **Unprotect `main`, or let the token through.** If a branch protection rule or ruleset requires pull requests on `main`, the push is rejected. Allow GitHub Actions (or the owner of `SYNC_TOKEN`) to bypass the rule.

## Upstream changes to workflow files

GitHub never lets the default `GITHUB_TOKEN` push commits that add or change files under `.github/workflows`, whatever `permissions:` says. Upstream edits its workflows often, so on some days the push will fail. The REST endpoint `POST /repos/{owner}/{repo}/merge-upstream` and `gh repo sync` don't get around this: GitHub checks them the same way and answers HTTP 422 ("refusing to allow a GitHub App to create or update workflow … without `workflows` permission").

When this happens, the job fails, pushes nothing, and says so in the summary. To fix it, do one of these:

- **Add a `SYNC_TOKEN` secret (recommended).** Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) that covers only this repository, with the repository permissions **Contents: Read and write** and **Workflows: Read and write**. Add it under **Settings → Secrets and variables → Actions** as `SYNC_TOKEN`. The workflow uses it automatically when it is set and falls back to `GITHUB_TOKEN` when it isn't. Fine-grained tokens expire, so renew this one before it runs out.
- **Sync once by hand.** Click **Sync fork** on the repository page. Later runs work with `GITHUB_TOKEN` again until upstream changes a workflow file.

Pushes made with `GITHUB_TOKEN` don't trigger other workflows. Pushes made with `SYNC_TOKEN` do, so upstream workflows that run on `push` to `main` will start after each sync.

## Upstream workflows in this fork

The fork carries every upstream workflow in `.github/workflows` (CI, releases, mobile builds, relay deploys, issue and PR bots, and more). Once Actions is enabled they may run on their own triggers, including schedules. Most of them fail without upstream's secrets. To stop one, disable it in the Actions tab (**⋯ → Disable workflow**). Editing or deleting the upstream files would cause merge conflicts later, so disabling them in the Actions tab is the better option.

## Checks on this fork's pull requests

Upstream's **CI** workflow only runs on Blacksmith runners, which this fork does not have, so its jobs wait and are then cancelled. [`.github/workflows/fork-ci.yml`](../.github/workflows/fork-ci.yml) exists only in this fork and runs `vp run check:changed` on GitHub's own runners instead. Its check is called **Fork check**.

It covers what that command covers: format, lint, types, unused code, translations, and the tests beside the changed files. It does not run the full test suites, the desktop build, or the release checks, and its summary lists the ones it left out.
