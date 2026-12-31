import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NodeId,
  PositiveInt,
  SecretRef,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { SecretReference } from "./secretReference.ts";

// Filename-safe on purpose: these ids are path segments. `makeEntityId` stays
// unexported because the other entity ids are not constrained this way.
const FactoryFileName = TrimmedNonEmptyString.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,63}$/));

const makeFactoryId = <Brand extends string>(brand: Parameters<typeof Schema.brand<Brand>>[0]) =>
  FactoryFileName.pipe(Schema.brand<Brand>(brand));

export const FactoryRequestId = makeFactoryId("FactoryRequestId");
export type FactoryRequestId = typeof FactoryRequestId.Type;
export const FactoryTaskId = makeFactoryId("FactoryTaskId");
export type FactoryTaskId = typeof FactoryTaskId.Type;
export const FactoryInterviewId = makeFactoryId("FactoryInterviewId");
export type FactoryInterviewId = typeof FactoryInterviewId.Type;
export const FactoryDecisionId = makeFactoryId("FactoryDecisionId");
export type FactoryDecisionId = typeof FactoryDecisionId.Type;

export const FactoryDomain = Schema.Literals([
  "business-central",
  "sharepoint",
  "power-automate",
  "power-apps",
  "power-bi",
  "azure-foundry",
]);
export type FactoryDomain = typeof FactoryDomain.Type;

export const FactoryUserActor = Schema.Struct({
  kind: Schema.Literal("user"),
  name: TrimmedNonEmptyString,
}).annotate({ description: "A person. An agent cannot fill this in." });
export type FactoryUserActor = typeof FactoryUserActor.Type;

const VerbatimText = Schema.String.check(
  Schema.makeFilter((value: string) => value.trim().length > 0 || "Expected a non-blank string."),
).annotate({ description: "Stored verbatim, including surrounding whitespace." });

const storedDocumentFields = {
  schemaVersion: Schema.Literal(1),
  revision: PositiveInt,
  updatedAt: IsoDateTime,
};

const Sha256 = TrimmedNonEmptyString.check(Schema.isPattern(/^[a-fA-F0-9]{64}$/)).annotate({
  description: "Lower or upper hex SHA-256 of the file bytes.",
});

const isRelativeArtifactPath = Schema.makeFilter((value: string) => {
  if (value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:/.test(value)) {
    return "Artifact file paths stay relative to the store.";
  }
  return value.split(/[\\/]/).includes("..") ? "Artifact file paths cannot contain '..'." : true;
});

export const ArtifactPointer = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("file"),
    path: TrimmedNonEmptyString.check(isRelativeArtifactPath),
    sha256: Schema.optional(Sha256),
  }),
  Schema.Struct({
    kind: Schema.Literal("git"),
    ref: Schema.optional(TrimmedNonEmptyString),
    commit: Schema.optional(TrimmedNonEmptyString),
    path: Schema.optional(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    kind: Schema.Literal("external"),
    system: TrimmedNonEmptyString,
    id: TrimmedNonEmptyString,
    url: Schema.optional(TrimmedNonEmptyString),
  }),
]).annotate({ description: "Where an artifact lives. Not a copy of its bytes." });
export type ArtifactPointer = typeof ArtifactPointer.Type;

const EnvVarName = TrimmedNonEmptyString.check(Schema.isPattern(/^[A-Z_][A-Z0-9_]*$/)).annotate({
  description: "Environment variable name. The value stays in the environment.",
});

export const SecretHandle = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("env"), name: EnvVarName }),
  Schema.Struct({ kind: Schema.Literal("secretRef"), ref: SecretRef }),
  Schema.Struct({ kind: Schema.Literal("secretReference"), reference: SecretReference }),
]).annotate({
  description: "Points at a secret. No variant carries the secret value.",
});
export type SecretHandle = typeof SecretHandle.Type;

export const InputRef = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("literal"), value: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("sharedFact"), key: TrimmedNonEmptyString }),
  Schema.Struct({
    kind: Schema.Literal("taskOutput"),
    fromTask: FactoryTaskId,
    output: TrimmedNonEmptyString,
  }),
  Schema.Struct({ kind: Schema.Literal("artifact"), pointer: ArtifactPointer }),
]).annotate({ description: "A brief input. A secret is never an input kind." });
export type InputRef = typeof InputRef.Type;

const confirmationFields = {
  confirmedBy: FactoryUserActor,
  at: IsoDateTime,
  userReply: VerbatimText.annotate({ description: "The person's reply, verbatim." }),
};

export const RoundConfirmation = Schema.Union([
  Schema.Struct({ ...confirmationFields, verdict: Schema.Literal("accept") }),
  Schema.Struct({
    ...confirmationFields,
    verdict: Schema.Literal("reject"),
    reason: Schema.optional(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    ...confirmationFields,
    verdict: Schema.Literal("modify"),
    modifications: Schema.NonEmptyArray(TrimmedNonEmptyString),
  }),
]).annotate({ description: "A person's verdict on one round or on the whole interview." });
export type RoundConfirmation = typeof RoundConfirmation.Type;

const FactoryBoardTask = Schema.Struct({
  taskId: FactoryTaskId,
  domain: FactoryDomain,
  dependsOn: Schema.Array(FactoryTaskId),
});

const FactoryEnvironment = Schema.Struct({
  stage: Schema.Literals(["dev", "sandbox", "production"]),
  tenant: Schema.optional(TrimmedNonEmptyString),
});
export type FactoryEnvironment = typeof FactoryEnvironment.Type;

export const FactoryBoard = Schema.Struct({
  ...storedDocumentFields,
  requestId: FactoryRequestId,
  goal: TrimmedNonEmptyString,
  scope: Schema.Struct({
    in: Schema.Array(TrimmedNonEmptyString),
    out: Schema.Array(TrimmedNonEmptyString),
  }),
  users: Schema.Array(TrimmedNonEmptyString),
  environment: FactoryEnvironment,
  sharedFacts: Schema.Record(Schema.String, Schema.String),
  definitionOfDone: Schema.Array(TrimmedNonEmptyString),
  interviews: Schema.Array(FactoryInterviewId),
  tasks: Schema.Array(FactoryBoardTask),
  finalConfirmation: Schema.optional(RoundConfirmation),
}).annotate({ description: "Shared context for one factory request. The orchestrator writes it." });
export type FactoryBoard = typeof FactoryBoard.Type;

const isAbsoluteStoreRoot = Schema.makeFilter(
  (value: string) =>
    value.startsWith("/") ||
    /^[A-Za-z]:\\/.test(value) ||
    "storeRoot must be an absolute path (starts with / or a drive like C:\\).",
);

export const FactoryBrief = Schema.Struct({
  ...storedDocumentFields,
  taskId: FactoryTaskId,
  requestId: FactoryRequestId,
  domain: FactoryDomain,
  // Approvals, launches, and results are keyed by brief revision, so a new environment has to be a
  // new brief revision or work done in dev would count for production.
  environment: FactoryEnvironment,
  storeRoot: TrimmedNonEmptyString.check(isAbsoluteStoreRoot),
  thinSlice: TrimmedNonEmptyString,
  dependsOn: Schema.Array(FactoryTaskId),
  inputs: Schema.Record(Schema.String, InputRef),
  expectedOutputs: Schema.Array(TrimmedNonEmptyString),
  decisionIds: Schema.Array(FactoryDecisionId),
  definitionOfDone: Schema.Array(TrimmedNonEmptyString),
  constraints: Schema.Struct({
    writesAllowed: Schema.Literals(["none", "dev-only"]),
    productionRequiresApproval: Schema.Literal(true),
  }),
  secrets: Schema.Record(Schema.String, SecretHandle),
  interviewSessionId: Schema.optional(FactoryInterviewId),
}).annotate({ description: "One domain task's contract. The orchestrator writes it." });
export type FactoryBrief = typeof FactoryBrief.Type;

export const factoryClientRequestId = (input: {
  readonly requestId: string;
  readonly taskId: string;
  readonly briefRevision: number;
  readonly attempt: number;
}): string => `${input.requestId}:${input.taskId}:r${input.briefRevision}:a${input.attempt}`;

export const FactoryLaunchRecord = Schema.Struct({
  ...storedDocumentFields,
  requestId: FactoryRequestId,
  taskId: FactoryTaskId,
  briefRevision: PositiveInt,
  attempt: PositiveInt,
  clientRequestId: TrimmedNonEmptyString.annotate({
    description:
      "delegate_task key <requestId>:<taskId>:r<briefRevision>:a<attempt>. It dedupes within one provider session only.",
  }),
  delegatedTaskId: Schema.optional(NodeId),
  launchedAt: IsoDateTime,
})
  .check(
    Schema.makeFilter(
      (record) =>
        record.clientRequestId ===
          factoryClientRequestId({
            requestId: record.requestId,
            taskId: record.taskId,
            briefRevision: record.briefRevision,
            attempt: record.attempt,
          }) || "clientRequestId must be <requestId>:<taskId>:r<briefRevision>:a<attempt>.",
    ),
  )
  .annotate({
    description:
      "Written by the orchestrator before delegate_task. May later gain delegatedTaskId.",
  });
export type FactoryLaunchRecord = typeof FactoryLaunchRecord.Type;

const FactoryConsumedResult = Schema.Struct({
  taskId: FactoryTaskId,
  briefRevision: PositiveInt,
  attempt: PositiveInt,
});

const FactoryWrite = Schema.Struct({
  who: TrimmedNonEmptyString.annotate({ description: "The identity the write ran as." }),
  what: TrimmedNonEmptyString,
  where: TrimmedNonEmptyString,
  at: IsoDateTime,
});

export const FactoryTaskResult = Schema.Struct({
  ...storedDocumentFields,
  requestId: FactoryRequestId,
  taskId: FactoryTaskId,
  briefRevision: PositiveInt,
  attempt: PositiveInt,
  outcome: Schema.Literals(["done", "blocked", "failed", "cancelled"]),
  outputs: Schema.Record(Schema.String, Schema.String),
  consumed: Schema.Array(FactoryConsumedResult),
  artifacts: Schema.Array(ArtifactPointer),
  assumptions: Schema.Array(TrimmedNonEmptyString),
  openQuestions: Schema.Array(TrimmedNonEmptyString),
  writes: Schema.Array(FactoryWrite).annotate({
    description: "Every change this attempt made outside the store.",
  }),
  summary: TrimmedNonEmptyString,
  failure: Schema.optional(
    Schema.Struct({
      kind: Schema.Literals([
        "token_expired",
        "permission_denied",
        "validation",
        "upstream_failed",
        "other",
      ]),
      message: TrimmedNonEmptyString,
    }),
  ),
  finishedAt: IsoDateTime,
}).annotate({
  description:
    "Written by the sub-agent of that attempt, or by the orchestrator when the child ended without one.",
});
export type FactoryTaskResult = typeof FactoryTaskResult.Type;

export const FactoryApproval = Schema.Struct({
  ...storedDocumentFields,
  requestId: FactoryRequestId,
  taskId: FactoryTaskId,
  briefRevision: PositiveInt,
  approvedBy: FactoryUserActor,
  userReply: VerbatimText,
  at: IsoDateTime,
}).annotate({
  description: "A person's approval of a production write for one brief revision.",
});
export type FactoryApproval = typeof FactoryApproval.Type;

export const FactoryInterviewScope = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("orchestrator") }),
  Schema.Struct({
    kind: Schema.Literal("domain"),
    domain: FactoryDomain,
    taskId: Schema.optional(FactoryTaskId),
  }),
]);
export type FactoryInterviewScope = typeof FactoryInterviewScope.Type;

const FactoryQuestionRef = Schema.Struct({
  round: PositiveInt,
  number: PositiveInt,
});

const FactoryInterviewQuestion = Schema.Struct({
  number: PositiveInt,
  title: TrimmedNonEmptyString,
  question: TrimmedNonEmptyString,
  recommendedAnswer: TrimmedNonEmptyString,
  dependsOn: Schema.Array(FactoryQuestionRef),
});

const FactoryInterviewAnswer = Schema.Struct({
  number: PositiveInt,
  answer: VerbatimText,
});

const FactoryInterviewSummaryItem = Schema.Struct({
  decision: TrimmedNonEmptyString,
  chosen: TrimmedNonEmptyString,
  alternativesRejected: Schema.Array(TrimmedNonEmptyString),
});

const roundFields = {
  round: PositiveInt,
  reasks: Schema.optional(PositiveInt),
  questions: Schema.NonEmptyArray(FactoryInterviewQuestion),
  answers: Schema.Array(FactoryInterviewAnswer),
  summary: Schema.Array(FactoryInterviewSummaryItem),
};

export const FactoryInterviewRound = Schema.Union([
  Schema.Struct({ ...roundFields, state: Schema.Literal("awaitingAnswers") }),
  Schema.Struct({ ...roundFields, state: Schema.Literal("awaitingConfirmation") }),
  Schema.Struct({
    ...roundFields,
    state: Schema.Literal("confirmed"),
    confirmation: RoundConfirmation,
  }),
]);
export type FactoryInterviewRound = typeof FactoryInterviewRound.Type;

export const FactoryDecisionRecord = Schema.Struct({
  decisionId: FactoryDecisionId,
  sessionId: FactoryInterviewId,
  round: PositiveInt,
  question: Schema.optional(FactoryQuestionRef),
  decision: TrimmedNonEmptyString,
  chosen: TrimmedNonEmptyString,
  alternativesRejected: Schema.Array(TrimmedNonEmptyString),
  verdict: Schema.Literals(["accept", "modify"]),
  confirmedBy: FactoryUserActor,
  confirmedAt: IsoDateTime,
  supersedes: Schema.optional(FactoryDecisionId),
});
export type FactoryDecisionRecord = typeof FactoryDecisionRecord.Type;

const FactoryGlossaryEntry = Schema.Struct({
  term: TrimmedNonEmptyString,
  meaning: TrimmedNonEmptyString,
});

export const FactoryInterviewSession = Schema.Struct({
  ...storedDocumentFields,
  sessionId: FactoryInterviewId,
  requestId: FactoryRequestId,
  attempt: PositiveInt,
  scope: FactoryInterviewScope,
  rounds: Schema.Array(FactoryInterviewRound),
  finalConfirmation: Schema.optional(RoundConfirmation),
  decisions: Schema.Array(FactoryDecisionRecord),
  glossary: Schema.Array(FactoryGlossaryEntry),
}).annotate({ description: "Written by the interviewing agent of that attempt." });
export type FactoryInterviewSession = typeof FactoryInterviewSession.Type;

const strictDecode = { onExcessProperty: "error" as const };

export const decodeFactoryBoard = Schema.decodeUnknownSync(FactoryBoard, strictDecode);
export const decodeFactoryBrief = Schema.decodeUnknownSync(FactoryBrief, strictDecode);
export const decodeFactoryLaunchRecord = Schema.decodeUnknownSync(
  FactoryLaunchRecord,
  strictDecode,
);
export const decodeFactoryTaskResult = Schema.decodeUnknownSync(FactoryTaskResult, strictDecode);
export const decodeFactoryApproval = Schema.decodeUnknownSync(FactoryApproval, strictDecode);
export const decodeFactoryInterviewSession = Schema.decodeUnknownSync(
  FactoryInterviewSession,
  strictDecode,
);
export const decodeSecretHandle = Schema.decodeUnknownSync(SecretHandle, strictDecode);
export const decodeInputRef = Schema.decodeUnknownSync(InputRef, strictDecode);
export const decodeArtifactPointer = Schema.decodeUnknownSync(ArtifactPointer, strictDecode);

export const FACTORY_DOCUMENT_WRITERS = {
  board: ["orchestrator"],
  brief: ["orchestrator"],
  launch: ["orchestrator"],
  approval: ["orchestrator"],
  interview: ["interviewing-agent"],
  // The orchestrator only records an attempt whose child ended without a result.
  result: ["sub-agent", "orchestrator"],
} as const;
export type FactoryDocumentKind = keyof typeof FACTORY_DOCUMENT_WRITERS;

const factorySeparator = (storeRoot: string): "\\" | "/" =>
  /^[A-Za-z]:\\/.test(storeRoot) || storeRoot.includes("\\") ? "\\" : "/";

const factoryJoin = (storeRoot: string, ...parts: readonly string[]): string => {
  const separator = factorySeparator(storeRoot);
  return [storeRoot.replace(/[\\/]+$/, ""), ".factory", ...parts].join(separator);
};

export const factoryBoardPath = (
  storeRoot: string,
  requestId: FactoryRequestId,
  revision: number,
): string => factoryJoin(storeRoot, requestId, "board", `r${revision}.yaml`);

export const factoryBriefPath = (
  storeRoot: string,
  requestId: FactoryRequestId,
  taskId: FactoryTaskId,
  revision: number,
): string => factoryJoin(storeRoot, requestId, "briefs", taskId, `r${revision}.yaml`);

export const factoryLaunchPath = (
  storeRoot: string,
  requestId: FactoryRequestId,
  taskId: FactoryTaskId,
  briefRevision: number,
  attempt: number,
): string =>
  factoryJoin(storeRoot, requestId, "launches", taskId, `r${briefRevision}-a${attempt}.yaml`);

export const factoryApprovalPath = (
  storeRoot: string,
  requestId: FactoryRequestId,
  taskId: FactoryTaskId,
  briefRevision: number,
): string => factoryJoin(storeRoot, requestId, "approvals", taskId, `r${briefRevision}.yaml`);

export const factoryInterviewPath = (
  storeRoot: string,
  requestId: FactoryRequestId,
  sessionId: FactoryInterviewId,
  attempt: number,
): string => factoryJoin(storeRoot, requestId, "interviews", sessionId, `a${attempt}.yaml`);

export const factoryResultPath = (
  storeRoot: string,
  requestId: FactoryRequestId,
  taskId: FactoryTaskId,
  briefRevision: number,
  attempt: number,
): string =>
  factoryJoin(storeRoot, requestId, "results", taskId, `r${briefRevision}-a${attempt}.yaml`);

/** Highest revision or attempt. An empty list has no current document. */
export const highestFactoryNumber = (values: ReadonlyArray<number>): number | undefined => {
  let highest: number | undefined;
  for (const value of values) {
    if (highest === undefined || value > highest) highest = value;
  }
  return highest;
};

export type FactoryGraphIssue =
  | {
      readonly code: "duplicateTaskId";
      readonly taskId: FactoryTaskId;
      readonly source: "board" | "brief";
    }
  | {
      readonly code: "unknownDependency";
      readonly taskId: FactoryTaskId;
      readonly dependency: FactoryTaskId;
    }
  | { readonly code: "selfDependency"; readonly taskId: FactoryTaskId }
  | { readonly code: "dependencyCycle"; readonly path: readonly FactoryTaskId[] }
  | { readonly code: "briefTaskNotOnBoard"; readonly taskId: FactoryTaskId }
  | {
      readonly code: "briefRequestMismatch";
      readonly taskId: FactoryTaskId;
      readonly requestId: FactoryRequestId;
    }
  | {
      readonly code: "briefDomainMismatch";
      readonly taskId: FactoryTaskId;
      readonly boardDomain: FactoryDomain;
      readonly briefDomain: FactoryDomain;
    }
  | {
      readonly code: "briefEnvironmentMismatch";
      readonly taskId: FactoryTaskId;
      readonly boardEnvironment: FactoryEnvironment;
      readonly briefEnvironment: FactoryEnvironment;
    }
  | {
      readonly code: "briefDependsOnMismatch";
      readonly taskId: FactoryTaskId;
      readonly boardDependsOn: readonly FactoryTaskId[];
      readonly briefDependsOn: readonly FactoryTaskId[];
    }
  | {
      readonly code: "taskOutputNotDependency";
      readonly taskId: FactoryTaskId;
      readonly input: string;
      readonly fromTask: FactoryTaskId;
    }
  | {
      readonly code: "taskOutputUnknown";
      readonly taskId: FactoryTaskId;
      readonly input: string;
      readonly fromTask: FactoryTaskId;
      readonly output: string;
    }
  | {
      readonly code: "sharedFactMissing";
      readonly taskId: FactoryTaskId;
      readonly input: string;
      readonly key: string;
    }
  | {
      readonly code: "decisionNotInSessions" | "decisionSuperseded" | "decisionAmbiguous";
      readonly taskId: FactoryTaskId;
      readonly decisionId: FactoryDecisionId;
    }
  | {
      readonly code: "interviewSessionNotOnBoard";
      readonly taskId: FactoryTaskId;
      readonly sessionId: FactoryInterviewId;
    };

const sameIdMultiset = (left: readonly string[], right: readonly string[]): boolean => {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((id, index) => id === sortedRight[index]);
};

const sameEnvironment = (left: FactoryEnvironment, right: FactoryEnvironment): boolean =>
  left.stage === right.stage && left.tenant === right.tenant;

const findCycle = <Id extends string>(
  edges: ReadonlyMap<Id, readonly Id[]>,
): readonly Id[] | undefined => {
  const color = new Map<Id, "white" | "gray" | "black">();
  const stack: Id[] = [];
  let cycle: readonly Id[] | undefined;
  const visit = (id: Id): void => {
    if (cycle !== undefined) return;
    const state = color.get(id) ?? "white";
    if (state === "gray") {
      cycle = [...stack.slice(stack.indexOf(id)), id];
      return;
    }
    if (state === "black") return;
    color.set(id, "gray");
    stack.push(id);
    for (const dependency of edges.get(id) ?? []) {
      if (dependency !== id && edges.has(dependency)) visit(dependency);
    }
    stack.pop();
    color.set(id, "black");
  };
  for (const id of edges.keys()) visit(id);
  return cycle;
};

const transitiveDependencies = (
  taskId: FactoryTaskId,
  edges: ReadonlyMap<FactoryTaskId, readonly FactoryTaskId[]>,
): ReadonlySet<FactoryTaskId> => {
  const seen = new Set<FactoryTaskId>();
  const stack = [...(edges.get(taskId) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop();
    if (next === undefined || next === taskId || seen.has(next) || !edges.has(next)) continue;
    seen.add(next);
    for (const dependency of edges.get(next) ?? []) stack.push(dependency);
  }
  return seen;
};

const boardDecisions = (board: FactoryBoard, sessions: ReadonlyArray<FactoryInterviewSession>) => {
  const listed = new Set(board.interviews);
  const definedBy = new Map<FactoryDecisionId, FactoryInterviewId>();
  const ambiguous = new Set<FactoryDecisionId>();
  const superseded = new Set<FactoryDecisionId>();
  for (const session of sessions) {
    if (session.requestId !== board.requestId || !listed.has(session.sessionId)) continue;
    for (const { decisionId, supersedes } of session.decisions) {
      const definer = definedBy.get(decisionId);
      if (definer !== undefined && definer !== session.sessionId) ambiguous.add(decisionId);
      definedBy.set(decisionId, session.sessionId);
      if (supersedes !== undefined) superseded.add(supersedes);
    }
  }
  return { definedBy, ambiguous, superseded };
};

/**
 * Sessions are required so a brief's decision ids can be checked against the
 * interviews the board lists. Order of `dependsOn` does not matter.
 */
export function validateFactoryTaskGraph(
  board: FactoryBoard,
  briefs: ReadonlyArray<FactoryBrief>,
  sessions: ReadonlyArray<FactoryInterviewSession>,
): ReadonlyArray<FactoryGraphIssue> {
  const issues: FactoryGraphIssue[] = [];
  const edges = new Map<FactoryTaskId, readonly FactoryTaskId[]>();
  const knownTasks = new Set<FactoryTaskId>();
  for (const task of board.tasks) {
    if (knownTasks.has(task.taskId)) {
      issues.push({ code: "duplicateTaskId", taskId: task.taskId, source: "board" });
      continue;
    }
    knownTasks.add(task.taskId);
    edges.set(task.taskId, task.dependsOn);
    for (const dependency of task.dependsOn) {
      if (dependency === task.taskId) {
        issues.push({ code: "selfDependency", taskId: task.taskId });
      } else if (!board.tasks.some((candidate) => candidate.taskId === dependency)) {
        issues.push({ code: "unknownDependency", taskId: task.taskId, dependency });
      }
    }
  }
  const cycle = findCycle(edges);
  if (cycle !== undefined) issues.push({ code: "dependencyCycle", path: cycle });

  const decisions = boardDecisions(board, sessions);
  const interviews = new Set(board.interviews);
  const seenBriefs = new Set<FactoryTaskId>();
  for (const brief of briefs) {
    if (seenBriefs.has(brief.taskId)) {
      issues.push({ code: "duplicateTaskId", taskId: brief.taskId, source: "brief" });
    }
    seenBriefs.add(brief.taskId);
    if (brief.requestId !== board.requestId) {
      issues.push({
        code: "briefRequestMismatch",
        taskId: brief.taskId,
        requestId: brief.requestId,
      });
    }
    const boardTask = board.tasks.find((task) => task.taskId === brief.taskId);
    if (boardTask === undefined) {
      issues.push({ code: "briefTaskNotOnBoard", taskId: brief.taskId });
    } else {
      if (boardTask.domain !== brief.domain) {
        issues.push({
          code: "briefDomainMismatch",
          taskId: brief.taskId,
          boardDomain: boardTask.domain,
          briefDomain: brief.domain,
        });
      }
      if (!sameEnvironment(board.environment, brief.environment)) {
        issues.push({
          code: "briefEnvironmentMismatch",
          taskId: brief.taskId,
          boardEnvironment: board.environment,
          briefEnvironment: brief.environment,
        });
      }
      if (!sameIdMultiset(boardTask.dependsOn, brief.dependsOn)) {
        issues.push({
          code: "briefDependsOnMismatch",
          taskId: brief.taskId,
          boardDependsOn: boardTask.dependsOn,
          briefDependsOn: brief.dependsOn,
        });
      }
    }
    const upstream = transitiveDependencies(brief.taskId, edges);
    for (const [input, ref] of Object.entries(brief.inputs)) {
      if (ref.kind === "sharedFact" && !Object.hasOwn(board.sharedFacts, ref.key)) {
        issues.push({ code: "sharedFactMissing", taskId: brief.taskId, input, key: ref.key });
      }
      if (ref.kind !== "taskOutput") continue;
      if (!upstream.has(ref.fromTask)) {
        issues.push({
          code: "taskOutputNotDependency",
          taskId: brief.taskId,
          input,
          fromTask: ref.fromTask,
        });
      }
      const source = briefs.find((candidate) => candidate.taskId === ref.fromTask);
      if (source === undefined || !source.expectedOutputs.includes(ref.output)) {
        issues.push({
          code: "taskOutputUnknown",
          taskId: brief.taskId,
          input,
          fromTask: ref.fromTask,
          output: ref.output,
        });
      }
    }
    for (const decisionId of brief.decisionIds) {
      const code = !decisions.definedBy.has(decisionId)
        ? "decisionNotInSessions"
        : decisions.ambiguous.has(decisionId)
          ? "decisionAmbiguous"
          : decisions.superseded.has(decisionId)
            ? "decisionSuperseded"
            : undefined;
      if (code !== undefined) issues.push({ code, taskId: brief.taskId, decisionId });
    }
    if (brief.interviewSessionId !== undefined && !interviews.has(brief.interviewSessionId)) {
      issues.push({
        code: "interviewSessionNotOnBoard",
        taskId: brief.taskId,
        sessionId: brief.interviewSessionId,
      });
    }
  }
  return issues;
}

export type FactoryInterviewIssue =
  | {
      readonly code: "roundsNotContiguous";
      readonly sessionId: FactoryInterviewId;
      readonly rounds: readonly number[];
    }
  | {
      readonly code: "duplicateQuestionNumber";
      readonly sessionId: FactoryInterviewId;
      readonly round: number;
      readonly number: number;
    }
  | {
      readonly code: "questionDependsOnUnconfirmed";
      readonly sessionId: FactoryInterviewId;
      readonly round: number;
      readonly question: number;
      readonly dependsOn: { readonly round: number; readonly number: number };
    }
  | {
      readonly code: "roundNotAllowed";
      readonly sessionId: FactoryInterviewId;
      readonly round: number;
      readonly after: number;
    }
  | {
      readonly code: "confirmedRoundIncomplete";
      readonly sessionId: FactoryInterviewId;
      readonly round: number;
      readonly missing: "answer" | "summary";
    }
  | {
      readonly code: "confirmationNotExplicit";
      readonly sessionId: FactoryInterviewId;
      readonly where: "round" | "final";
      readonly round?: number;
    }
  | {
      readonly code: "finalConfirmationInvalid";
      readonly sessionId: FactoryInterviewId;
      readonly reason: "verdict" | "roundsOpen";
    }
  | {
      readonly code: "decisionRoundNotConfirmed";
      readonly sessionId: FactoryInterviewId;
      readonly decisionId: FactoryDecisionId;
      readonly round: number;
    }
  | {
      readonly code: "decisionMissing";
      readonly sessionId: FactoryInterviewId;
      readonly round: number;
      readonly decision: string;
    }
  | {
      readonly code: "decisionSessionMismatch" | "duplicateDecisionId" | "decisionQuestionMissing";
      readonly sessionId: FactoryInterviewId;
      readonly decisionId: FactoryDecisionId;
    }
  | {
      readonly code: "supersedesInvalid";
      readonly sessionId: FactoryInterviewId;
      readonly decisionId: FactoryDecisionId;
      readonly reason: "missing" | "self" | "cycle";
      readonly path?: readonly FactoryDecisionId[];
    };

const GENERIC_REPLY_WORDS = new Set(["ok", "okay", "continue", "go", "on", "sure", "fine"]);

// Words only, so punctuation or an emoji cannot make a generic reply look explicit.
const replyIsGeneric = (reply: string): boolean =>
  (reply.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).every((word) =>
    GENERIC_REPLY_WORDS.has(word),
  );

const mentionsQuestionNumber = (reply: string, questionNumbers: readonly number[]): boolean => {
  const tokens = reply.match(/\d+/g);
  if (tokens === null) return false;
  const wanted = new Set(questionNumbers.map(String));
  return tokens.some((token) => wanted.has(token));
};

const replyIsNotExplicit = (
  reply: string,
  questionNumbers: readonly number[] | undefined,
): boolean => {
  if (replyIsGeneric(reply)) return true;
  if (questionNumbers === undefined || questionNumbers.length <= 1) return false;
  return /^(?:yes|agreed)\b/i.test(reply.trim()) && !mentionsQuestionNumber(reply, questionNumbers);
};

const roundVerdict = (round: FactoryInterviewRound): "accept" | "reject" | "modify" | undefined =>
  round.state === "confirmed" ? round.confirmation.verdict : undefined;

const roundsAreContiguous = (rounds: readonly FactoryInterviewRound[]): boolean => {
  if (rounds.length === 0) return true;
  const numbers = rounds.map((round) => round.round).sort((left, right) => left - right);
  return numbers.every((number, index) => number === index + 1);
};

const rejectionWasReasked = (
  roundNumber: number,
  rounds: readonly FactoryInterviewRound[],
  seen = new Set<number>(),
): boolean => {
  if (seen.has(roundNumber)) return false;
  seen.add(roundNumber);
  return rounds.some((round) => {
    if (round.reasks !== roundNumber || round.round <= roundNumber || round.state !== "confirmed") {
      return false;
    }
    if (round.confirmation.verdict === "accept" || round.confirmation.verdict === "modify") {
      return true;
    }
    return (
      round.confirmation.verdict === "reject" && rejectionWasReasked(round.round, rounds, seen)
    );
  });
};

const roundIsSettled = (
  round: FactoryInterviewRound,
  rounds: readonly FactoryInterviewRound[],
): boolean => {
  const verdict = roundVerdict(round);
  if (verdict === "accept" || verdict === "modify") return true;
  return verdict === "reject" && rejectionWasReasked(round.round, rounds);
};

export function validateInterview(
  session: FactoryInterviewSession,
): ReadonlyArray<FactoryInterviewIssue> {
  const issues: FactoryInterviewIssue[] = [];
  const sessionId = session.sessionId;
  if (!roundsAreContiguous(session.rounds)) {
    issues.push({
      code: "roundsNotContiguous",
      sessionId,
      rounds: session.rounds.map((round) => round.round),
    });
  }
  const byNumber = new Map(session.rounds.map((round) => [round.round, round]));
  for (const round of session.rounds) {
    const seenQuestions = new Set<number>();
    for (const question of round.questions) {
      if (seenQuestions.has(question.number)) {
        issues.push({
          code: "duplicateQuestionNumber",
          sessionId,
          round: round.round,
          number: question.number,
        });
      }
      seenQuestions.add(question.number);
      for (const dependency of question.dependsOn) {
        const earlier = byNumber.get(dependency.round);
        const earlierVerdict = earlier === undefined ? undefined : roundVerdict(earlier);
        const questionExists =
          earlier?.questions.some((candidate) => candidate.number === dependency.number) ?? false;
        if (
          earlier === undefined ||
          dependency.round >= round.round ||
          (earlierVerdict !== "accept" && earlierVerdict !== "modify") ||
          !questionExists
        ) {
          issues.push({
            code: "questionDependsOnUnconfirmed",
            sessionId,
            round: round.round,
            question: question.number,
            dependsOn: dependency,
          });
        }
      }
    }
    const previous = byNumber.get(round.round - 1);
    if (round.round > 1 && previous !== undefined) {
      const previousVerdict = roundVerdict(previous);
      const accepted = previousVerdict === "accept" || previousVerdict === "modify";
      const reasked = previousVerdict === "reject" && round.reasks === previous.round;
      if (!accepted && !reasked) {
        issues.push({
          code: "roundNotAllowed",
          sessionId,
          round: round.round,
          after: previous.round,
        });
      }
    }
    if (round.state === "confirmed") {
      const answered = new Set(round.answers.map((answer) => answer.number));
      if (round.questions.some((question) => !answered.has(question.number))) {
        issues.push({
          code: "confirmedRoundIncomplete",
          sessionId,
          round: round.round,
          missing: "answer",
        });
      }
      if (round.summary.length === 0) {
        issues.push({
          code: "confirmedRoundIncomplete",
          sessionId,
          round: round.round,
          missing: "summary",
        });
      }
      const verdict = round.confirmation.verdict;
      for (const item of verdict === "reject" ? [] : round.summary) {
        // A modify verdict changes the choice, so only an accepted choice has to match.
        const recorded = session.decisions.some(
          (decision) =>
            decision.round === round.round &&
            decision.decision === item.decision &&
            (verdict === "modify" || decision.chosen === item.chosen),
        );
        if (!recorded) {
          issues.push({
            code: "decisionMissing",
            sessionId,
            round: round.round,
            decision: item.decision,
          });
        }
      }
      const questionNumbers = round.questions.map((question) => question.number);
      if (replyIsNotExplicit(round.confirmation.userReply, questionNumbers)) {
        issues.push({
          code: "confirmationNotExplicit",
          sessionId,
          where: "round",
          round: round.round,
        });
      }
    }
  }
  if (session.finalConfirmation !== undefined) {
    if (
      session.finalConfirmation.verdict !== "accept" &&
      session.finalConfirmation.verdict !== "modify"
    ) {
      issues.push({ code: "finalConfirmationInvalid", sessionId, reason: "verdict" });
    }
    if (
      session.rounds.length === 0 ||
      session.rounds.some((round) => !roundIsSettled(round, session.rounds))
    ) {
      issues.push({ code: "finalConfirmationInvalid", sessionId, reason: "roundsOpen" });
    }
    if (replyIsNotExplicit(session.finalConfirmation.userReply, undefined)) {
      issues.push({ code: "confirmationNotExplicit", sessionId, where: "final" });
    }
  }
  const decisionIds = new Set<FactoryDecisionId>();
  const supersedes = new Map<FactoryDecisionId, readonly FactoryDecisionId[]>();
  for (const decision of session.decisions) {
    if (decisionIds.has(decision.decisionId)) {
      issues.push({ code: "duplicateDecisionId", sessionId, decisionId: decision.decisionId });
    }
    decisionIds.add(decision.decisionId);
    if (decision.supersedes !== undefined && decision.supersedes !== decision.decisionId) {
      supersedes.set(decision.decisionId, [decision.supersedes]);
    }
  }
  const supersedeCycle = findCycle(supersedes);
  if (supersedeCycle !== undefined) {
    const decisionId = supersedeCycle[0];
    if (decisionId !== undefined) {
      issues.push({
        code: "supersedesInvalid",
        sessionId,
        decisionId,
        reason: "cycle",
        path: supersedeCycle,
      });
    }
  }
  for (const decision of session.decisions) {
    if (decision.sessionId !== sessionId) {
      issues.push({ code: "decisionSessionMismatch", sessionId, decisionId: decision.decisionId });
    }
    const round = byNumber.get(decision.round);
    const verdict = round === undefined ? undefined : roundVerdict(round);
    if (verdict !== "accept" && verdict !== "modify") {
      issues.push({
        code: "decisionRoundNotConfirmed",
        sessionId,
        decisionId: decision.decisionId,
        round: decision.round,
      });
    }
    if (decision.question !== undefined) {
      const onRound =
        round?.questions.some((question) => question.number === decision.question?.number) ?? false;
      if (decision.question.round !== decision.round || !onRound) {
        issues.push({
          code: "decisionQuestionMissing",
          sessionId,
          decisionId: decision.decisionId,
        });
      }
    }
    if (decision.supersedes === undefined) continue;
    if (decision.supersedes === decision.decisionId) {
      issues.push({
        code: "supersedesInvalid",
        sessionId,
        decisionId: decision.decisionId,
        reason: "self",
      });
    } else if (!decisionIds.has(decision.supersedes)) {
      issues.push({
        code: "supersedesInvalid",
        sessionId,
        decisionId: decision.decisionId,
        reason: "missing",
      });
    }
  }
  return issues;
}

export const FactoryCredentialKind = Schema.Literals([
  "bearer",
  "jwt",
  "clientSecret",
  "password",
  "accountKey",
  "base64",
]);
export type FactoryCredentialKind = typeof FactoryCredentialKind.Type;

export interface FactoryCredentialFinding {
  readonly path: string;
  readonly kind: FactoryCredentialKind;
}

const CREDENTIAL_NAMES = [
  ["clientSecret", "client[_-]?secret"],
  ["password", "password"],
  ["accountKey", "account[_-]?key"],
] as const satisfies ReadonlyArray<readonly [FactoryCredentialKind, string]>;

const CREDENTIAL_PATTERNS = CREDENTIAL_NAMES.map(([kind, name]) => ({
  kind,
  // After a colon the value must look like one token, so "password: not set" is prose.
  assigned: new RegExp(`${name}["']?\\s*(?:=|:\\s*["']?[^\\s"']{8})`, "i"),
  key: new RegExp(`${name}$`, "i"),
}));

const credentialKinds = (value: string, key: string): FactoryCredentialKind[] => {
  const kinds: FactoryCredentialKind[] = [];
  if (/\bBearer\s+[A-Za-z0-9\-._~+/]{8,}={0,2}/i.test(value)) kinds.push("bearer");
  if (/eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/.test(value)) kinds.push("jwt");
  for (const pattern of CREDENTIAL_PATTERNS) {
    if (pattern.assigned.test(value) || (pattern.key.test(key) && value.trim() !== "")) {
      kinds.push(pattern.kind);
    }
  }
  if (hasBase64Blob(value)) kinds.push("base64");
  return kinds;
};

// Random text switches between cases and digits every two characters or so. Paths and names are made
// of whole words, so their runs are longer.
const hasBase64Blob = (value: string): boolean =>
  (value.match(/[A-Za-z0-9+/]+={0,2}/g) ?? []).some((token) => {
    if (token.length < 32 || !/[a-z]/.test(token) || !/[A-Z]/.test(token)) return false;
    if (/^[0-9a-f]+$/i.test(token)) return false;
    const runs = token.match(/[A-Z]?[a-z]+|[A-Z]+|\d+|\+/g) ?? [];
    return token.length / runs.length < 4;
  });

/** Best-effort shape check. A miss is not proof the document holds no secret. */
export function findCredentialLikeStrings(
  document: unknown,
): ReadonlyArray<FactoryCredentialFinding> {
  const findings: FactoryCredentialFinding[] = [];
  const visit = (value: unknown, path: string, key: string): void => {
    if (typeof value === "string") {
      const here = path === "" ? "$" : path;
      for (const kind of credentialKinds(value, key)) findings.push({ path: here, kind });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`, key));
      return;
    }
    if (typeof value !== "object" || value === null) return;
    const isLiteralInput = "kind" in value && value.kind === "literal";
    for (const [childKey, child] of Object.entries(value)) {
      visit(
        child,
        path === "" ? childKey : `${path}.${childKey}`,
        isLiteralInput && childKey === "value" ? key : childKey,
      );
    }
  };
  visit(document, "", "");
  return findings;
}

export const FACTORY_TASK_STATUSES = [
  "draft",
  "waitingOnDependencies",
  "ready",
  "awaitingProductionApproval",
  "running",
  "blocked",
  "done",
  "failed",
  "cancelled",
] as const;

export const FactoryTaskStatus = Schema.Literals(FACTORY_TASK_STATUSES);
export type FactoryTaskStatus = typeof FactoryTaskStatus.Type;

// done -> ready is a new brief revision or a stale upstream, not an in-place edit.
// Any status can return to draft: the board's environment moved, or a new brief revision links an
// interview that is still open. Moving the environment back restores the status the task had.
// failed and blocked return to running when a later attempt is launched.
const FACTORY_TASK_TRANSITIONS = {
  draft: [
    "waitingOnDependencies",
    "ready",
    "awaitingProductionApproval",
    "running",
    "blocked",
    "done",
    "failed",
    "cancelled",
  ],
  waitingOnDependencies: ["draft", "ready", "awaitingProductionApproval", "cancelled"],
  ready: ["draft", "waitingOnDependencies", "awaitingProductionApproval", "running", "cancelled"],
  awaitingProductionApproval: ["draft", "waitingOnDependencies", "ready", "running", "cancelled"],
  running: [
    "draft",
    "ready",
    "waitingOnDependencies",
    "awaitingProductionApproval",
    "blocked",
    "done",
    "failed",
    "cancelled",
  ],
  blocked: [
    "draft",
    "running",
    "ready",
    "waitingOnDependencies",
    "awaitingProductionApproval",
    "cancelled",
  ],
  failed: [
    "draft",
    "running",
    "ready",
    "waitingOnDependencies",
    "awaitingProductionApproval",
    "cancelled",
  ],
  done: [
    "draft",
    "ready",
    "waitingOnDependencies",
    "awaitingProductionApproval",
    "running",
    "cancelled",
  ],
  cancelled: ["draft", "waitingOnDependencies", "ready", "awaitingProductionApproval", "running"],
} as const satisfies Record<FactoryTaskStatus, readonly FactoryTaskStatus[]>;

export function canTransition(from: FactoryTaskStatus, to: FactoryTaskStatus): boolean {
  const targets: readonly FactoryTaskStatus[] = FACTORY_TASK_TRANSITIONS[from];
  return targets.includes(to);
}

export interface FactoryUpstreamResultRef {
  readonly taskId: FactoryTaskId;
  readonly briefRevision: number;
  readonly attempt: number;
}

export interface DeriveFactoryTaskStatusInput {
  readonly board: FactoryBoard;
  readonly brief: FactoryBrief;
  readonly session?: FactoryInterviewSession;
  /** Every stored result for the task, in any order. */
  readonly results: ReadonlyArray<FactoryTaskResult>;
  readonly approval?: FactoryApproval;
  readonly launch?: FactoryLaunchRecord;
  readonly upstreamStatuses: Readonly<Record<string, FactoryTaskStatus>>;
  /** Current result of every task this one depends on, directly or through another task. */
  readonly upstreamResults: ReadonlyArray<FactoryUpstreamResultRef>;
}

const resultsForBrief = (
  brief: FactoryBrief,
  results: ReadonlyArray<FactoryTaskResult>,
): ReadonlyArray<FactoryTaskResult> =>
  results.filter(
    (result) =>
      result.requestId === brief.requestId &&
      result.taskId === brief.taskId &&
      result.briefRevision === brief.revision,
  );

const sameConsumedResult = (
  consumed: { readonly briefRevision: number; readonly attempt: number },
  current: { readonly briefRevision: number; readonly attempt: number },
): boolean =>
  consumed.briefRevision === current.briefRevision && consumed.attempt === current.attempt;

const doneResultIsStale = (
  result: FactoryTaskResult,
  upstreamResults: ReadonlyArray<FactoryUpstreamResultRef>,
): boolean => {
  if (result.outcome !== "done") return false;
  const currentByTask = new Map(upstreamResults.map((item) => [item.taskId, item]));
  return result.consumed.some((consumed) => {
    const current = currentByTask.get(consumed.taskId);
    return current === undefined || !sameConsumedResult(consumed, current);
  });
};

const doneResultMissesBrief = (brief: FactoryBrief, result: FactoryTaskResult): boolean =>
  result.outcome === "done" &&
  (brief.expectedOutputs.some((output) => !Object.hasOwn(result.outputs, output)) ||
    brief.dependsOn.some((taskId) => !result.consumed.some((item) => item.taskId === taskId)) ||
    (brief.constraints.writesAllowed === "none" && result.writes.length > 0));

const hasProductionApproval = (
  brief: FactoryBrief,
  approval: FactoryApproval | undefined,
): boolean =>
  approval !== undefined &&
  approval.requestId === brief.requestId &&
  approval.taskId === brief.taskId &&
  approval.briefRevision === brief.revision &&
  approval.approvedBy.kind === "user" &&
  !replyIsGeneric(approval.userReply);

const hasFinalInterviewConfirmation = (input: DeriveFactoryTaskStatusInput): boolean => {
  const confirmation = input.brief.interviewSessionId
    ? input.session?.sessionId === input.brief.interviewSessionId &&
      input.session.requestId === input.brief.requestId
      ? input.session.finalConfirmation
      : undefined
    : input.board.finalConfirmation;
  return (
    (confirmation?.verdict === "accept" || confirmation?.verdict === "modify") &&
    !replyIsGeneric(confirmation.userReply)
  );
};

// Cancelled for this brief revision stays cancelled; a later attempt does not clear it.
// A result from an older brief revision is ignored, so a new revision can leave cancelled.
export function deriveTaskStatus(input: DeriveFactoryTaskStatusInput): FactoryTaskStatus {
  const results = resultsForBrief(input.brief, input.results);
  if (results.some((result) => result.outcome === "cancelled")) return "cancelled";
  const latestAttempt = highestFactoryNumber(results.map((result) => result.attempt));
  const current = results.find((result) => result.attempt === latestAttempt);
  const effective =
    current !== undefined && doneResultIsStale(current, input.upstreamResults)
      ? undefined
      : current;
  if (
    input.brief.requestId !== input.board.requestId ||
    !sameEnvironment(input.board.environment, input.brief.environment)
  ) {
    return "draft";
  }
  if (
    input.board.environment.stage === "production" &&
    input.brief.constraints.writesAllowed !== "none" &&
    !hasProductionApproval(input.brief, input.approval)
  ) {
    return "awaitingProductionApproval";
  }
  if (
    input.launch !== undefined &&
    input.launch.requestId === input.brief.requestId &&
    input.launch.taskId === input.brief.taskId &&
    input.launch.briefRevision === input.brief.revision &&
    input.launch.attempt > (latestAttempt ?? 0)
  ) {
    return "running";
  }
  if (effective !== undefined && doneResultMissesBrief(input.brief, effective)) return "failed";
  if (
    effective?.outcome === "done" ||
    effective?.outcome === "blocked" ||
    effective?.outcome === "failed"
  ) {
    return effective.outcome;
  }
  if (input.brief.dependsOn.some((taskId) => input.upstreamStatuses[taskId] !== "done")) {
    return "waitingOnDependencies";
  }
  if (!hasFinalInterviewConfirmation(input)) return "draft";
  return "ready";
}
