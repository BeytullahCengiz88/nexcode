# Coding factory board

Shared context for one factory request. The schema and the pure checks live in
`packages/contracts/src/codingFactory.ts`. This page is the storage contract. Nothing here reads or
writes the disk.

Every stored document carries `schemaVersion` 1, `revision`, and `updatedAt`. Status is not one of
those fields.

## File layout

```text
<storeRoot>/.factory/<requestId>/
  board/r<revision>.yaml
  briefs/<taskId>/r<revision>.yaml
  launches/<taskId>/r<briefRev>-a<attempt>.yaml
  approvals/<taskId>/r<briefRev>.yaml
  interviews/<sessionId>/a<attempt>.yaml
  results/<taskId>/r<briefRev>-a<attempt>.yaml
```

The path helpers in the schema module build these. `storeRoot` is an absolute path. Current board
and current brief are the highest `revision`. Current result is the highest `attempt` whose
`briefRevision` equals the current brief. `highestFactoryNumber` is that maximum.

## Who writes what

| Path      | Writer                                      |
| --------- | ------------------------------------------- |
| Board     | Orchestrator                                |
| Brief     | Orchestrator                                |
| Launch    | Orchestrator                                |
| Approval  | Orchestrator, only after an explicit person |
| Interview | The interviewing agent of that attempt      |
| Result    | The sub-agent of that attempt               |

Each path names one writer. Two processes never share a file.

## Write protocol

Board and brief revisions are append-only. Create one exclusively: write a temp file in the same
directory, then link or rename without replacing. If that revision already exists, creation fails.
That is the compare-and-swap.

Result, launch, and approval files are write-once for their key. The orchestrator may rewrite a
launch file only to add `delegatedTaskId`, again via a temp file and rename. The interview file for
one attempt is rewritten by that same interviewer as rounds progress.

Readers open the renamed file only, so they never see a partial write.

The orchestrator writes the launch record before calling `delegate_task`. Its `clientRequestId` is
`<requestId>:<taskId>:r<briefRevision>:a<attempt>`, and that same string is the tool's
`clientRequestId`. A retry after a crash reattaches instead of starting a second child.

One live orchestrator per request.

## Status

`deriveTaskStatus` computes status from the current documents. First match wins:

1. `cancelled`, when the result for this brief revision has outcome `cancelled`. A later attempt
   does not clear it. A result from an older brief revision is ignored, so a new revision can.
2. A `done` result whose `consumed` entries are not the upstreams' current results is ignored.
3. `awaitingProductionApproval` when `environment.stage` is `production` and no user approval
   exists for this brief revision.
4. `running`, when a child is active for a launch of this brief revision that is newer than the
   stored result.
5. `done`, `blocked`, or `failed` from that result.
6. `waitingOnDependencies`, when a dependency is not `done`.
7. `draft`, when there is no final interview confirmation of `accept` or `modify`. A brief with
   `interviewSessionId` uses that session. Otherwise the board's `finalConfirmation` counts.
8. `ready`.

`FACTORY_TASK_TRANSITIONS` lists the changes a sequence of these documents can produce.
`canTransition` reads it. `done` returns to `ready` only when the brief revision moves or the done
result goes stale. `failed` and `blocked` return to `running` when the attempt increases.

Explicitness of a confirmation reply is `validateInterview`'s job. Status reads the verdict.

## Interview

`validateInterview` checks one session.

Rounds are numbered `1..n` with no gaps. Question numbers are unique inside a round. A question may
depend only on a question in an earlier round that was confirmed `accept` or `modify`.

Round `k+1` exists only when round `k` was confirmed `accept` or `modify`, or round `k` was rejected
and round `k+1` sets `reasks` to `k`. A rejected round stays in the file. It is re-asked, not
skipped or overwritten.

A confirmed round has an answer for every question and a non-empty summary. `finalConfirmation` is
`accept` or `modify`, and only once every round is settled: `accept` or `modify`, or a rejection
whose re-ask chain ended that way. Decision records point at a confirmed `accept` or `modify` round
in this session. `supersedes` points at a different existing decision and must not cycle.

A confirmation whose reply is only `ok`, `okay`, `continue`, `ok, continue`, `go on`, `sure`, or
`fine` is not explicit. `yes` is not explicit on a round with more than one question unless the
reply names a question number.

## Secrets

`SecretHandle` is `env`, `secretRef`, or `secretReference`. No variant has a value. An input cannot
be a secret. Decoders use `onExcessProperty: "error"`, so a `value` beside a handle fails.

`findCredentialLikeStrings` scans every string for bearer tokens, JWT-shaped text, `client_secret=`,
`password=`, connection strings with `AccountKey=` or `Password=`, and long base64 blobs (32
characters or more, mixed-case or padded). It returns paths. It is a guard, not proof. A hex digest
is not treated as a blob.

## Limitations

Domain agents must use `delegate_task` isolation `shared`. A worktree child does not see this store,
and committing `.factory/` does not fix that. A linked-machine child on another host cannot read
these files; that needs a later look at SQLite or the event store. One live orchestrator per
request.

## Ids

`FactoryRequestId`, `FactoryTaskId`, `FactoryInterviewId`, and `FactoryDecisionId` are branded
strings matching `^[a-z0-9][a-z0-9-]{0,63}$`, so they are safe as path segments.
