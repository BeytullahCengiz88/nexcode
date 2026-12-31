import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import {
  FACTORY_DOCUMENT_WRITERS,
  FACTORY_TASK_STATUSES,
  FACTORY_TASK_TRANSITIONS,
  canTransition,
  decodeArtifactPointer,
  decodeFactoryApproval,
  decodeFactoryBoard,
  decodeFactoryBrief,
  decodeFactoryInterviewSession,
  decodeFactoryLaunchRecord,
  decodeFactoryTaskResult,
  decodeInputRef,
  decodeSecretHandle,
  deriveTaskStatus,
  factoryApprovalPath,
  factoryBoardPath,
  factoryBriefPath,
  factoryClientRequestId,
  factoryInterviewPath,
  factoryLaunchPath,
  factoryResultPath,
  FactoryTaskId,
  findCredentialLikeStrings,
  highestFactoryNumber,
  validateFactoryTaskGraph,
  validateInterview,
  type DeriveFactoryTaskStatusInput,
  type FactoryBoard,
  type FactoryBrief,
  type FactoryInterviewSession,
  type FactoryTaskStatus,
} from "./codingFactory.ts";

const decodeTaskId = Schema.decodeSync(FactoryTaskId);
const taskB = decodeTaskId("task-b");

const at = "2026-06-01T00:00:00.000Z";
const actor = { kind: "user" as const, name: "Ada" };
const stored = { schemaVersion: 1 as const, revision: 1, updatedAt: at };
const constraints = { writesAllowed: "none" as const, productionRequiresApproval: true as const };

const accept = (userReply = "Accept the sandbox tenant for question 1.") => ({
  verdict: "accept" as const,
  confirmedBy: actor,
  at,
  userReply,
});

const question = (
  number: number,
  dependsOn: ReadonlyArray<{ round: number; number: number }> = [],
) => ({
  number,
  title: `Question ${number}`,
  question: `What about ${number}?`,
  recommendedAnswer: `Use the sandbox for ${number}`,
  dependsOn,
});

const answer = (number: number) => ({ number, answer: `Sandbox ${number}` });

const summaryItem = () => ({
  decision: "Tenant",
  chosen: "contoso-sandbox",
  alternativesRejected: ["prod"],
});

const confirmedRound = (round: number, patch: Record<string, unknown> = {}) => ({
  round,
  questions: [question(1)],
  answers: [answer(1)],
  summary: [summaryItem()],
  state: "confirmed" as const,
  confirmation: accept(),
  ...patch,
});

const sessionPlain = (rounds: ReadonlyArray<unknown>, patch: Record<string, unknown> = {}) => ({
  ...stored,
  sessionId: "session-1",
  requestId: "req-1",
  attempt: 1,
  scope: { kind: "orchestrator" as const },
  rounds,
  decisions: [],
  glossary: [{ term: "tenant", meaning: "The sandbox directory" }],
  ...patch,
});

const loadSession = (plain: unknown) => decodeFactoryInterviewSession(plain);

const decision = (id: string, patch: Record<string, unknown> = {}) => ({
  decisionId: id,
  sessionId: "session-1",
  round: 1,
  decision: "Tenant",
  chosen: "contoso-sandbox",
  alternativesRejected: ["prod"],
  verdict: "accept" as const,
  confirmedBy: actor,
  confirmedAt: at,
  ...patch,
});

interface PlainBrief {
  schemaVersion: 1;
  revision: number;
  updatedAt: string;
  taskId: string;
  requestId: string;
  domain: string;
  environment: { stage: string; tenant?: string };
  storeRoot: string;
  thinSlice: string;
  dependsOn: string[];
  inputs: Record<string, unknown>;
  expectedOutputs: string[];
  decisionIds: string[];
  definitionOfDone: string[];
  constraints: typeof constraints;
  secrets: Record<string, unknown>;
  interviewSessionId?: string;
}

const briefPlain = (
  taskId: string,
  domain: string,
  dependsOn: readonly string[],
  patch: Partial<PlainBrief> = {},
): PlainBrief => ({
  ...stored,
  taskId,
  requestId: "req-1",
  domain,
  environment: { stage: "dev" },
  storeRoot: "/work/repo",
  thinSlice: `Slice for ${taskId}`,
  dependsOn: [...dependsOn],
  inputs: {},
  expectedOutputs: taskId === "task-c" ? ["model"] : taskId === "task-b" ? ["dataset"] : ["report"],
  decisionIds: [],
  definitionOfDone: ["The sandbox fixture returns"],
  constraints,
  secrets: {},
  ...patch,
});

const atIndex = <T>(items: readonly T[], index: number): T => {
  const item = items[index];
  if (item === undefined) throw new Error(`missing fixture ${index}`);
  return item;
};

const validParts = () => ({
  board: {
    ...stored,
    requestId: "req-1",
    goal: "Ship the sandbox integration",
    scope: { in: ["sandbox"], out: ["production data"] },
    users: ["Ada"],
    environment: { stage: "dev" as const },
    sharedFacts: { tenant: "contoso-sandbox" },
    definitionOfDone: ["Sandbox accepts the fixture"],
    interviews: ["session-1"],
    tasks: [
      { taskId: "task-c", domain: "sharepoint", dependsOn: [] as string[] },
      { taskId: "task-b", domain: "power-automate", dependsOn: ["task-c"] },
      { taskId: "task-a", domain: "power-bi", dependsOn: ["task-b", "task-c"] },
    ] as Array<{ taskId: string; domain: string; dependsOn: string[] }>,
  },
  briefs: [
    briefPlain("task-c", "sharepoint", []),
    briefPlain("task-b", "power-automate", ["task-c"]),
    briefPlain("task-a", "power-bi", ["task-c", "task-b"], {
      inputs: {
        model: { kind: "taskOutput", fromTask: "task-c", output: "model" },
        dataset: { kind: "taskOutput", fromTask: "task-b", output: "dataset" },
        tenant: { kind: "sharedFact", key: "tenant" },
      },
      decisionIds: ["decision-1"],
      interviewSessionId: "session-1",
      secrets: { api: { kind: "env", name: "AZURE_CLIENT_ID" } },
    }),
  ],
  sessions: [sessionPlain([confirmedRound(1)], { decisions: [decision("decision-1")] })],
});

const loadGraph = (parts: ReturnType<typeof validParts>) => ({
  board: decodeFactoryBoard(parts.board),
  briefs: parts.briefs.map((brief) => decodeFactoryBrief(brief)),
  sessions: parts.sessions.map((session) => decodeFactoryInterviewSession(session)),
});

const graphIssues = (parts: ReturnType<typeof validParts>) => {
  const loaded = loadGraph(parts);
  return validateFactoryTaskGraph(loaded.board, loaded.briefs, loaded.sessions);
};

const codes = (issues: ReadonlyArray<{ code: string }>) => issues.map((issue) => issue.code);

describe("factory ids and stored documents", () => {
  it("accepts a filename-safe id and schema version 1", () => {
    const board = decodeFactoryBoard(validParts().board);
    expect(board.requestId).toBe("req-1");
    expect(board.schemaVersion).toBe(1);
    expect(board.revision).toBe(1);
  });

  it("rejects an id that is not a safe path segment", () => {
    const parts = validParts();
    expect(() => decodeFactoryBoard({ ...parts.board, requestId: "Req_1" })).toThrow();
    expect(() => decodeFactoryBoard({ ...parts.board, requestId: "a".repeat(65) })).toThrow();
  });

  it("rejects a schema version other than 1", () => {
    const parts = validParts();
    expect(() => decodeFactoryBoard({ ...parts.board, schemaVersion: 2 })).toThrow();
  });

  it("rejects a revision below 1", () => {
    const parts = validParts();
    expect(() => decodeFactoryBoard({ ...parts.board, revision: 0 })).toThrow();
  });

  it("rejects an extra key on a document", () => {
    const parts = validParts();
    expect(() => decodeFactoryBoard({ ...parts.board, extra: true })).toThrow();
  });
});

describe("secrets, inputs, and artifacts", () => {
  it("decodes secret handles that carry no value", () => {
    expect(decodeSecretHandle({ kind: "env", name: "AZURE_CLIENT_ID" })).toMatchObject({
      kind: "env",
      name: "AZURE_CLIENT_ID",
    });
    expect(decodeSecretHandle({ kind: "secretRef", ref: "secret-1" }).kind).toBe("secretRef");
    expect(
      decodeSecretHandle({
        kind: "secretReference",
        reference: { provider: "onepassword", reference: "op://vault/item" },
      }).kind,
    ).toBe("secretReference");
  });

  it("rejects a value beside a secret handle", () => {
    expect(() =>
      decodeSecretHandle({ kind: "env", name: "AZURE_CLIENT_ID", value: "not-a-real-secret" }),
    ).toThrow();
    const brief = atIndex(validParts().briefs, 2);
    expect(() =>
      decodeFactoryBrief({
        ...brief,
        secrets: { api: { kind: "env", name: "AZURE_CLIENT_ID", value: "not-a-real-secret" } },
      }),
    ).toThrow();
  });

  it("rejects an environment variable name that is not uppercase", () => {
    expect(() => decodeSecretHandle({ kind: "env", name: "azureToken" })).toThrow();
  });

  it("accepts a literal input and rejects a secret input kind", () => {
    expect(decodeInputRef({ kind: "literal", value: "sandbox" })).toMatchObject({
      kind: "literal",
      value: "sandbox",
    });
    expect(() => decodeInputRef({ kind: "secret", ref: "secret-1" })).toThrow();
  });

  it("accepts a relative artifact path and an optional sha256", () => {
    expect(
      decodeArtifactPointer({
        kind: "file",
        path: "out/report.md",
        sha256: "ab".repeat(32),
      }),
    ).toMatchObject({ kind: "file", path: "out/report.md" });
    expect(decodeArtifactPointer({ kind: "git", ref: "main" }).kind).toBe("git");
    expect(
      decodeArtifactPointer({ kind: "external", system: "sharepoint", id: "item-1" }).kind,
    ).toBe("external");
  });

  it("rejects an absolute artifact path, a parent segment, and a bad sha256", () => {
    expect(() => decodeArtifactPointer({ kind: "file", path: "/etc/passwd" })).toThrow();
    expect(() => decodeArtifactPointer({ kind: "file", path: "C:\\temp\\secret" })).toThrow();
    expect(() => decodeArtifactPointer({ kind: "file", path: "docs/../../etc/passwd" })).toThrow();
    expect(() =>
      decodeArtifactPointer({ kind: "file", path: "out/report.md", sha256: "abcd" }),
    ).toThrow();
  });
});

describe("briefs, launches, and paths", () => {
  it("accepts an absolute store root", () => {
    const brief = atIndex(validParts().briefs, 0);
    expect(decodeFactoryBrief(brief).storeRoot).toBe("/work/repo");
    expect(decodeFactoryBrief({ ...brief, storeRoot: "C:\\work\\repo" }).storeRoot).toBe(
      "C:\\work\\repo",
    );
  });

  it("rejects a relative store root", () => {
    const brief = atIndex(validParts().briefs, 0);
    expect(() => decodeFactoryBrief({ ...brief, storeRoot: "work/repo" })).toThrow();
    expect(() => decodeFactoryBrief({ ...brief, storeRoot: "C:/work/repo" })).toThrow();
  });

  it("requires production approval to be true and writes to be none or dev-only", () => {
    const brief = atIndex(validParts().briefs, 0);
    expect(
      decodeFactoryBrief({
        ...brief,
        constraints: { writesAllowed: "dev-only", productionRequiresApproval: true },
      }).constraints.writesAllowed,
    ).toBe("dev-only");
    expect(() =>
      decodeFactoryBrief({
        ...brief,
        constraints: { writesAllowed: "none", productionRequiresApproval: false },
      }),
    ).toThrow();
    expect(() =>
      decodeFactoryBrief({
        ...brief,
        constraints: { writesAllowed: "production", productionRequiresApproval: true },
      }),
    ).toThrow();
  });

  it("accepts the deterministic delegate_task clientRequestId", () => {
    const clientRequestId = factoryClientRequestId({
      requestId: "req-1",
      taskId: "task-a",
      briefRevision: 2,
      attempt: 3,
    });
    expect(clientRequestId).toBe("req-1:task-a:r2:a3");
    expect(
      decodeFactoryLaunchRecord({
        ...stored,
        requestId: "req-1",
        taskId: "task-a",
        briefRevision: 2,
        attempt: 3,
        clientRequestId,
        launchedAt: at,
      }).clientRequestId,
    ).toBe(clientRequestId);
  });

  it("rejects a clientRequestId that would launch a second child", () => {
    expect(() =>
      decodeFactoryLaunchRecord({
        ...stored,
        requestId: "req-1",
        taskId: "task-a",
        briefRevision: 2,
        attempt: 3,
        clientRequestId: "req-1:task-a:r2:a4",
        launchedAt: at,
      }),
    ).toThrow();
  });

  it("accepts a modify confirmation with modifications and rejects an empty list", () => {
    const round = confirmedRound(1, {
      confirmation: {
        verdict: "modify",
        confirmedBy: actor,
        at,
        userReply: "Change question 1 to the other sandbox.",
        modifications: ["Use the second sandbox"],
      },
    });
    expect(loadSession(sessionPlain([round])).rounds[0]?.state).toBe("confirmed");
    expect(() =>
      loadSession(
        sessionPlain([
          confirmedRound(1, {
            confirmation: {
              verdict: "modify",
              confirmedBy: actor,
              at,
              userReply: "Change question 1 to the other sandbox.",
              modifications: [],
            },
          }),
        ]),
      ),
    ).toThrow();
  });

  it("builds one path per writer and keeps Windows separators", () => {
    expect(factoryBoardPath("/work/repo", "req-1", 2)).toBe(
      "/work/repo/.factory/req-1/board/r2.yaml",
    );
    expect(factoryBoardPath("/work/repo/", "req-1", 2)).toBe(
      "/work/repo/.factory/req-1/board/r2.yaml",
    );
    expect(factoryBriefPath("/work/repo", "req-1", "task-a", 3)).toBe(
      "/work/repo/.factory/req-1/briefs/task-a/r3.yaml",
    );
    expect(factoryLaunchPath("/work/repo", "req-1", "task-a", 3, 2)).toBe(
      "/work/repo/.factory/req-1/launches/task-a/r3-a2.yaml",
    );
    expect(factoryApprovalPath("/work/repo", "req-1", "task-a", 3)).toBe(
      "/work/repo/.factory/req-1/approvals/task-a/r3.yaml",
    );
    expect(factoryInterviewPath("/work/repo", "req-1", "session-1", 2)).toBe(
      "/work/repo/.factory/req-1/interviews/session-1/a2.yaml",
    );
    expect(factoryResultPath("/work/repo", "req-1", "task-a", 3, 2)).toBe(
      "/work/repo/.factory/req-1/results/task-a/r3-a2.yaml",
    );
    expect(factoryBoardPath("C:\\work\\repo", "req-1", 2)).toBe(
      "C:\\work\\repo\\.factory\\req-1\\board\\r2.yaml",
    );
    const paths = [
      factoryBoardPath("/work/repo", "req-1", 1),
      factoryBriefPath("/work/repo", "req-1", "task-a", 1),
      factoryLaunchPath("/work/repo", "req-1", "task-a", 1, 1),
      factoryApprovalPath("/work/repo", "req-1", "task-a", 1),
      factoryInterviewPath("/work/repo", "req-1", "session-1", 1),
      factoryResultPath("/work/repo", "req-1", "task-a", 1, 1),
    ];
    expect(new Set(paths).size).toBe(paths.length);
    expect(FACTORY_DOCUMENT_WRITERS.board).toEqual(["orchestrator"]);
    expect(FACTORY_DOCUMENT_WRITERS.result).toEqual(["sub-agent", "orchestrator"]);
    expect(FACTORY_DOCUMENT_WRITERS.interview).toEqual(["interviewing-agent"]);
    expect(highestFactoryNumber([1, 4, 2])).toBe(4);
    expect(highestFactoryNumber([])).toBeUndefined();
  });
});

describe("validateFactoryTaskGraph", () => {
  it("accepts a brief whose outputs, facts, and decisions match the board", () => {
    expect(graphIssues(validParts())).toEqual([]);
  });

  it("reports a duplicate task id", () => {
    const parts = validParts();
    parts.board.tasks.push({ ...atIndex(parts.board.tasks, 0) });
    expect(codes(graphIssues(parts))).toContain("duplicateTaskId");
    const briefs = validParts();
    briefs.briefs.push({ ...atIndex(briefs.briefs, 0) });
    expect(graphIssues(briefs)).toContainEqual(
      expect.objectContaining({ code: "duplicateTaskId", source: "brief" }),
    );
  });

  it("reports an unknown dependency", () => {
    const parts = validParts();
    atIndex(parts.board.tasks, 0).dependsOn = ["missing-task"];
    atIndex(parts.briefs, 0).dependsOn = ["missing-task"];
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({ code: "unknownDependency", dependency: "missing-task" }),
    );
  });

  it("reports a self-dependency", () => {
    const parts = validParts();
    atIndex(parts.board.tasks, 0).dependsOn = ["task-c"];
    atIndex(parts.briefs, 0).dependsOn = ["task-c"];
    expect(codes(graphIssues(parts))).toEqual(["selfDependency"]);
  });

  it("reports a dependency cycle and its path", () => {
    const parts = validParts();
    parts.board.tasks = [
      { taskId: "task-a", domain: "power-bi", dependsOn: ["task-b"] },
      { taskId: "task-b", domain: "sharepoint", dependsOn: ["task-a"] },
    ];
    parts.briefs = [
      briefPlain("task-a", "power-bi", ["task-b"]),
      briefPlain("task-b", "sharepoint", ["task-a"]),
    ];
    parts.sessions = [];
    parts.board.interviews = [];
    const issues = graphIssues(parts);
    expect(issues).toContainEqual({
      code: "dependencyCycle",
      path: ["task-a", "task-b", "task-a"],
    });
  });

  it("reports a brief whose task is not on the board", () => {
    const parts = validParts();
    parts.briefs.push(briefPlain("task-z", "sharepoint", []));
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({ code: "briefTaskNotOnBoard", taskId: "task-z" }),
    );
  });

  it("reports a brief domain that disagrees with the board", () => {
    const parts = validParts();
    atIndex(parts.briefs, 2).domain = "sharepoint";
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({
        code: "briefDomainMismatch",
        taskId: "task-a",
        boardDomain: "power-bi",
        briefDomain: "sharepoint",
      }),
    );
  });

  it("reports a brief environment that disagrees with the board", () => {
    const parts = validParts();
    atIndex(parts.briefs, 2).environment = { stage: "dev", tenant: "contoso" };
    expect(graphIssues(parts)).toEqual([
      {
        code: "briefEnvironmentMismatch",
        taskId: "task-a",
        boardEnvironment: { stage: "dev" },
        briefEnvironment: { stage: "dev", tenant: "contoso" },
      },
    ]);
  });

  it("reports a brief dependsOn list that disagrees with the board", () => {
    const parts = validParts();
    atIndex(parts.briefs, 2).dependsOn = [];
    expect(codes(graphIssues(parts))).toEqual(["briefDependsOnMismatch"]);
  });

  it("reports a task output that is not a transitive dependency", () => {
    const parts = validParts();
    atIndex(parts.briefs, 1).inputs = {
      report: { kind: "taskOutput", fromTask: "task-a", output: "report" },
    };
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({
        code: "taskOutputNotDependency",
        taskId: "task-b",
        fromTask: "task-a",
      }),
    );
  });

  it("reports a task output the upstream brief does not expect", () => {
    const parts = validParts();
    atIndex(parts.briefs, 2).inputs = {
      model: { kind: "taskOutput", fromTask: "task-c", output: "missing" },
    };
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({
        code: "taskOutputUnknown",
        fromTask: "task-c",
        output: "missing",
      }),
    );
  });

  it("reports a shared fact the board does not have", () => {
    const parts = validParts();
    atIndex(parts.briefs, 2).inputs = { region: { kind: "sharedFact", key: "region" } };
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({ code: "sharedFactMissing", key: "region" }),
    );
  });

  it("reports a decision that is not on a session the board lists", () => {
    const parts = validParts();
    atIndex(parts.briefs, 2).decisionIds = ["missing-decision"];
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({ code: "decisionNotInSessions", decisionId: "missing-decision" }),
    );
    const unlisted = validParts();
    unlisted.sessions = [
      sessionPlain([confirmedRound(1)], {
        sessionId: "session-2",
        decisions: [decision("decision-1", { sessionId: "session-2" })],
      }),
    ];
    expect(graphIssues(unlisted)).toContainEqual(
      expect.objectContaining({ code: "decisionNotInSessions", decisionId: "decision-1" }),
    );
  });

  it("reports an interview session the board does not list", () => {
    const parts = validParts();
    atIndex(parts.briefs, 2).interviewSessionId = "missing-session";
    expect(graphIssues(parts)).toContainEqual(
      expect.objectContaining({
        code: "interviewSessionNotOnBoard",
        sessionId: "missing-session",
      }),
    );
  });
});

describe("validateInterview", () => {
  const issuesFor = (plain: unknown) => validateInterview(loadSession(plain));

  it("accepts contiguous rounds whose questions were confirmed", () => {
    expect(
      issuesFor(
        sessionPlain([
          confirmedRound(1),
          {
            round: 2,
            questions: [question(1, [{ round: 1, number: 1 }])],
            answers: [],
            summary: [],
            state: "awaitingAnswers",
          },
        ]),
      ),
    ).toEqual([]);
  });

  it("rejects a gap in round numbers", () => {
    expect(codes(issuesFor(sessionPlain([confirmedRound(1), confirmedRound(3)])))).toContain(
      "roundsNotContiguous",
    );
  });

  it("rejects a duplicate question number in one round", () => {
    expect(
      codes(
        issuesFor(
          sessionPlain([
            {
              round: 1,
              questions: [question(1), question(1)],
              answers: [],
              summary: [],
              state: "awaitingAnswers",
            },
          ]),
        ),
      ),
    ).toEqual(["duplicateQuestionNumber"]);
  });

  it("rejects a dependency on a question that is not in an earlier confirmed round", () => {
    expect(
      codes(
        issuesFor(
          sessionPlain([
            confirmedRound(1),
            {
              round: 2,
              questions: [question(1, [{ round: 1, number: 9 }])],
              answers: [],
              summary: [],
              state: "awaitingAnswers",
            },
          ]),
        ),
      ),
    ).toEqual(["questionDependsOnUnconfirmed"]);
  });

  it("allows a re-ask after a rejected round", () => {
    const reask = sessionPlain([
      confirmedRound(1, {
        confirmation: {
          verdict: "reject",
          confirmedBy: actor,
          at,
          userReply: "The tenant should be the other sandbox.",
          reason: "Wrong tenant",
        },
      }),
      {
        round: 2,
        reasks: 1,
        questions: [question(1)],
        answers: [],
        summary: [],
        state: "awaitingAnswers",
      },
    ]);
    expect(issuesFor(reask)).toEqual([]);
  });

  it("rejects a round that skips a rejection instead of re-asking it", () => {
    expect(
      codes(
        issuesFor(
          sessionPlain([
            confirmedRound(1, {
              confirmation: {
                verdict: "reject",
                confirmedBy: actor,
                at,
                userReply: "The tenant should be the other sandbox.",
              },
            }),
            {
              round: 2,
              questions: [question(1)],
              answers: [],
              summary: [],
              state: "awaitingAnswers",
            },
          ]),
        ),
      ),
    ).toEqual(["roundNotAllowed"]);
  });

  it("requires a confirmed round to answer every question and summarize", () => {
    expect(codes(issuesFor(sessionPlain([confirmedRound(1, { answers: [] })])))).toContain(
      "confirmedRoundIncomplete",
    );
    expect(issuesFor(sessionPlain([confirmedRound(1, { summary: [] })]))).toContainEqual(
      expect.objectContaining({ code: "confirmedRoundIncomplete", missing: "summary" }),
    );
  });

  it("flags a generic confirmation and accepts a reply that names the question", () => {
    for (const reply of [
      "OK",
      "Ok!",
      "OK, continue.",
      "ok continue",
      "Sure, go on.",
      "\u{1F44D}",
    ]) {
      expect(
        codes(issuesFor(sessionPlain([confirmedRound(1, { confirmation: accept(reply) })]))),
        reply,
      ).toEqual(["confirmationNotExplicit"]);
    }
    for (const reply of ["yes", "Agreed."]) {
      const multi = confirmedRound(1, {
        questions: [question(1), question(2)],
        answers: [answer(1), answer(2)],
        confirmation: accept(reply),
      });
      expect(codes(issuesFor(sessionPlain([multi]))), reply).toEqual(["confirmationNotExplicit"]);
    }
    expect(
      issuesFor(
        sessionPlain([
          confirmedRound(1, {
            questions: [question(1), question(2)],
            answers: [answer(1), answer(2)],
            confirmation: accept("yes, question 1 and question 2"),
          }),
        ]),
      ),
    ).toEqual([]);
    expect(issuesFor(sessionPlain([confirmedRound(1, { confirmation: accept("yes") })]))).toEqual(
      [],
    );
  });

  it("accepts a final confirmation only after every round is settled", () => {
    expect(
      issuesFor(
        sessionPlain([confirmedRound(1)], { finalConfirmation: accept("Ship the sandbox plan.") }),
      ),
    ).toEqual([]);
    const rejectedThenReasked = sessionPlain(
      [
        confirmedRound(1, {
          confirmation: {
            verdict: "reject",
            confirmedBy: actor,
            at,
            userReply: "The tenant should be the other sandbox.",
          },
        }),
        confirmedRound(2, { reasks: 1 }),
      ],
      { finalConfirmation: accept("Ship the sandbox plan.") },
    );
    expect(issuesFor(rejectedThenReasked)).toEqual([]);
  });

  it("rejects a final reject, an early final confirmation, and a generic final reply", () => {
    expect(
      issuesFor(
        sessionPlain([confirmedRound(1)], {
          finalConfirmation: {
            verdict: "reject",
            confirmedBy: actor,
            at,
            userReply: "Do not ship this plan.",
          },
        }),
      ),
    ).toContainEqual(
      expect.objectContaining({ code: "finalConfirmationInvalid", reason: "verdict" }),
    );
    expect(
      codes(
        issuesFor(
          sessionPlain(
            [
              confirmedRound(1),
              {
                round: 2,
                questions: [question(1)],
                answers: [],
                summary: [],
                state: "awaitingAnswers",
              },
            ],
            { finalConfirmation: accept("Ship the sandbox plan.") },
          ),
        ),
      ),
    ).toContain("finalConfirmationInvalid");
    expect(
      issuesFor(sessionPlain([confirmedRound(1)], { finalConfirmation: accept("ok") })),
    ).toContainEqual(expect.objectContaining({ code: "confirmationNotExplicit", where: "final" }));
  });

  it("accepts a decision on a confirmed round", () => {
    expect(
      issuesFor(sessionPlain([confirmedRound(1)], { decisions: [decision("decision-1")] })),
    ).toEqual([]);
  });

  it("rejects a decision whose round is not confirmed accept or modify", () => {
    expect(
      codes(
        issuesFor(
          sessionPlain(
            [
              {
                round: 1,
                questions: [question(1)],
                answers: [],
                summary: [],
                state: "awaitingAnswers",
              },
            ],
            { decisions: [decision("decision-1")] },
          ),
        ),
      ),
    ).toContain("decisionRoundNotConfirmed");
  });

  it("accepts a decision that supersedes an earlier one", () => {
    expect(
      issuesFor(
        sessionPlain([confirmedRound(1)], {
          decisions: [
            decision("decision-1"),
            decision("decision-2", { supersedes: "decision-1", verdict: "modify" }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("rejects a supersede that is missing, itself, or cyclic", () => {
    expect(
      issuesFor(
        sessionPlain([confirmedRound(1)], {
          decisions: [decision("decision-1", { supersedes: "missing-decision" })],
        }),
      ),
    ).toContainEqual(expect.objectContaining({ code: "supersedesInvalid", reason: "missing" }));
    expect(
      issuesFor(
        sessionPlain([confirmedRound(1)], {
          decisions: [decision("decision-1", { supersedes: "decision-1" })],
        }),
      ),
    ).toContainEqual(expect.objectContaining({ code: "supersedesInvalid", reason: "self" }));
    expect(
      issuesFor(
        sessionPlain([confirmedRound(1)], {
          decisions: [
            decision("decision-1", { supersedes: "decision-2" }),
            decision("decision-2", { supersedes: "decision-1" }),
          ],
        }),
      ),
    ).toContainEqual(
      expect.objectContaining({
        code: "supersedesInvalid",
        reason: "cycle",
        path: ["decision-1", "decision-2", "decision-1"],
      }),
    );
  });
});

describe("findCredentialLikeStrings", () => {
  const kindsAt = (value: string) =>
    findCredentialLikeStrings({ note: value })
      .filter((finding) => finding.path === "note")
      .map((finding) => finding.kind);

  it("finds a bearer token and ignores the word bearer", () => {
    expect(kindsAt("Bearer fake-token-not-real")).toContain("bearer");
    expect(kindsAt("the bearer of bad news")).toEqual([]);
  });

  it("finds a JWT-shaped string and ignores a dotted sentence", () => {
    expect(kindsAt("eyJhbGciOiJub25lIn0.eyJzdWIiOiJmYWtlIn0.bm90LXJlYWw")).toContain("jwt");
    expect(kindsAt("header.payload.signature")).toEqual([]);
  });

  it("finds client_secret= and ignores the name alone", () => {
    expect(kindsAt("client_secret=fake-not-a-secret")).toContain("clientSecret");
    expect(kindsAt("client_secret is not set")).toEqual([]);
  });

  it("finds password= and ignores the word password", () => {
    expect(kindsAt("Server=tcp:not-real.example;Password=FakePasswordNotReal;")).toContain(
      "password",
    );
    expect(kindsAt("the password is not stored")).toEqual([]);
  });

  it("finds AccountKey= and ignores the name alone", () => {
    expect(kindsAt("AccountKey=FakeKeyNotReal0123456789")).toContain("accountKey");
    expect(kindsAt("AccountKey is not stored")).toEqual([]);
  });

  it("finds a long base64 blob and ignores a short token and a hex digest", () => {
    const blob = "bm90IGEgcmVhbCBzZWNyZXQgYmxvYiBmb3IgdGVzdHM=";
    expect(blob.length).toBeGreaterThanOrEqual(32);
    expect(kindsAt(blob)).toContain("base64");
    expect(kindsAt("c2hvcnQgZmFrZQ==")).toEqual([]);
    expect(kindsAt("ab".repeat(32))).toEqual([]);
    expect(findCredentialLikeStrings({ goal: "Ship the sandbox" })).toEqual([]);
  });

  it("reports the path of a nested string", () => {
    expect(
      findCredentialLikeStrings({
        rounds: [{ answers: [{ answer: "password=fake-not-a-secret" }] }],
      }),
    ).toContainEqual({ path: "rounds[0].answers[0].answer", kind: "password" });
  });
});

describe("deriveTaskStatus", () => {
  const confirmation = accept("Ship the sandbox plan.");

  const board = (patch: Record<string, unknown> = {}) =>
    decodeFactoryBoard({
      ...stored,
      requestId: "req-1",
      goal: "Ship the sandbox integration",
      scope: { in: ["sandbox"], out: ["production data"] },
      users: ["Ada"],
      environment: { stage: "dev" },
      sharedFacts: {},
      definitionOfDone: ["Sandbox accepts the fixture"],
      interviews: [],
      tasks: [{ taskId: "task-a", domain: "sharepoint", dependsOn: [] }],
      ...patch,
    });

  const brief = (patch: Record<string, unknown> = {}) =>
    decodeFactoryBrief({
      ...briefPlain("task-a", "sharepoint", []),
      ...patch,
    });

  const launch = (briefRevision: number, attempt: number) =>
    decodeFactoryLaunchRecord({
      ...stored,
      requestId: "req-1",
      taskId: "task-a",
      briefRevision,
      attempt,
      clientRequestId: factoryClientRequestId({
        requestId: "req-1",
        taskId: "task-a",
        briefRevision,
        attempt,
      }),
      launchedAt: at,
    });

  const result = (
    briefRevision: number,
    attempt: number,
    outcome: "done" | "blocked" | "failed" | "cancelled",
    patch: Record<string, unknown> = {},
  ) =>
    decodeFactoryTaskResult({
      ...stored,
      requestId: "req-1",
      taskId: "task-a",
      briefRevision,
      attempt,
      outcome,
      outputs: {},
      consumed: [],
      artifacts: [],
      assumptions: [],
      openQuestions: [],
      summary: "Finished the sandbox slice",
      finishedAt: at,
      ...patch,
    });

  const approval = (
    briefRevision: number,
    userReply = "Approve the production write for this brief.",
  ) =>
    decodeFactoryApproval({
      ...stored,
      requestId: "req-1",
      taskId: "task-a",
      briefRevision,
      approvedBy: actor,
      userReply,
      at,
    });

  interface World {
    readonly board: FactoryBoard;
    readonly brief: FactoryBrief;
    readonly session?: FactoryInterviewSession;
    readonly results?: ReadonlyArray<ReturnType<typeof result>>;
    readonly approval?: ReturnType<typeof approval>;
    readonly launch?: ReturnType<typeof launch>;
    readonly upstreamStatuses: Readonly<Record<string, FactoryTaskStatus>>;
    readonly upstreamResults: DeriveFactoryTaskStatusInput["upstreamResults"];
  }

  const derive = (world: World): FactoryTaskStatus =>
    deriveTaskStatus({
      board: world.board,
      brief: world.brief,
      results: world.results ?? [],
      upstreamStatuses: world.upstreamStatuses,
      upstreamResults: world.upstreamResults,
      ...(world.session !== undefined ? { session: world.session } : {}),
      ...(world.approval !== undefined ? { approval: world.approval } : {}),
      ...(world.launch !== undefined ? { launch: world.launch } : {}),
    });

  const readyBoard = () => board({ finalConfirmation: confirmation });
  const upstream = { taskId: taskB, briefRevision: 1, attempt: 1 };

  it("follows the transition table across a sequence of documents", () => {
    let world: World = {
      board: board(),
      brief: brief(),
      upstreamStatuses: { "task-b": "draft" },
      upstreamResults: [],
    };
    const steps: ReadonlyArray<{
      readonly name: string;
      readonly status: FactoryTaskStatus;
      readonly apply: (world: World) => World;
    }> = [
      {
        name: "no confirmation",
        status: "draft",
        apply: (current) => current,
      },
      {
        name: "dependency not done",
        status: "waitingOnDependencies",
        apply: (current) => ({ ...current, brief: brief({ dependsOn: ["task-b"] }) }),
      },
      {
        name: "dependency done, interview open",
        status: "draft",
        apply: (current) => ({
          ...current,
          upstreamStatuses: { "task-b": "done" },
        }),
      },
      {
        name: "interview confirmed",
        status: "ready",
        apply: (current) => ({ ...current, board: readyBoard() }),
      },
      {
        name: "child launched",
        status: "running",
        apply: (current) => ({ ...current, launch: launch(1, 1) }),
      },
      {
        name: "attempt blocked",
        status: "blocked",
        apply: (current) => ({
          ...current,
          results: [result(1, 1, "blocked")],
        }),
      },
      {
        name: "retry after blocked",
        status: "running",
        apply: (current) => ({ ...current, launch: launch(1, 2) }),
      },
      {
        name: "attempt failed",
        status: "failed",
        apply: (current) => ({
          ...current,
          results: [result(1, 2, "failed")],
        }),
      },
      {
        name: "retry after failed",
        status: "running",
        apply: (current) => ({ ...current, launch: launch(1, 3) }),
      },
      {
        name: "attempt cancelled",
        status: "cancelled",
        apply: (current) => ({
          ...current,
          results: [result(1, 3, "cancelled")],
        }),
      },
      {
        name: "new brief revision ignores the old cancellation",
        status: "ready",
        apply: (current) => ({ ...current, brief: brief({ revision: 2, dependsOn: ["task-b"] }) }),
      },
      {
        name: "launch the new revision",
        status: "running",
        apply: (current) => ({ ...current, launch: launch(2, 1) }),
      },
      {
        name: "done against the current upstream",
        status: "done",
        apply: (current) => ({
          ...current,
          upstreamResults: [upstream],
          results: [result(2, 1, "done", { consumed: [upstream] })],
        }),
      },
      {
        name: "brief revision makes the done result stale",
        status: "ready",
        apply: (current) => ({
          ...current,
          brief: brief({ revision: 3, dependsOn: ["task-b"] }),
        }),
      },
      {
        name: "launch the revised brief",
        status: "running",
        apply: (current) => ({ ...current, launch: launch(3, 1) }),
      },
      {
        name: "done again",
        status: "done",
        apply: (current) => ({
          ...current,
          results: [result(3, 1, "done", { consumed: [upstream] })],
        }),
      },
      {
        name: "upstream moved, so the done result is stale",
        status: "ready",
        apply: (current) => ({
          ...current,
          upstreamResults: [{ ...upstream, attempt: 2 }],
        }),
      },
      {
        name: "board moved to production, brief still written for dev",
        status: "draft",
        apply: (current) => ({
          ...current,
          board: board({
            finalConfirmation: confirmation,
            environment: { stage: "production" },
          }),
        }),
      },
      {
        name: "brief revised for production, approved only for the old revision",
        status: "awaitingProductionApproval",
        apply: (current) => ({
          ...current,
          approval: approval(3),
          brief: brief({
            revision: 4,
            dependsOn: ["task-b"],
            environment: { stage: "production" },
          }),
        }),
      },
      {
        name: "user approved this brief revision",
        status: "ready",
        apply: (current) => ({ ...current, approval: approval(4) }),
      },
      {
        name: "launch in production",
        status: "running",
        apply: (current) => ({ ...current, launch: launch(4, 1) }),
      },
      {
        name: "done in production",
        status: "done",
        apply: (current) => ({
          ...current,
          results: [result(4, 1, "done", { consumed: [{ ...upstream, attempt: 2 }] })],
        }),
      },
      {
        name: "tenant changed after the task was done and approved",
        status: "draft",
        apply: (current) => ({
          ...current,
          board: board({
            finalConfirmation: confirmation,
            environment: { stage: "production", tenant: "other" },
          }),
        }),
      },
    ];

    const seen: FactoryTaskStatus[] = [];
    let previous: FactoryTaskStatus | undefined;
    for (const step of steps) {
      world = step.apply(world);
      const status = derive(world);
      expect(status, step.name).toBe(step.status);
      if (previous !== undefined && previous !== status) {
        expect(canTransition(previous, status), `${previous} -> ${status}`).toBe(true);
      }
      seen.push(status);
      previous = status;
    }
    expect([...new Set(seen)].sort()).toEqual([...FACTORY_TASK_STATUSES].sort());
  });

  it("keeps a cancelled result for this revision above a newer launch", () => {
    const status = derive({
      board: readyBoard(),
      brief: brief(),
      results: [result(1, 1, "cancelled", { consumed: [upstream] })],
      launch: launch(1, 2),
      upstreamStatuses: {},
      upstreamResults: [],
    });
    expect(status).toBe("cancelled");
  });

  it("keeps a cancelled attempt above a later attempt's result", () => {
    const cancelledThenDone = {
      board: readyBoard(),
      results: [result(1, 2, "done"), result(1, 1, "cancelled")],
      upstreamStatuses: {},
      upstreamResults: [],
    };
    expect(derive({ ...cancelledThenDone, brief: brief() })).toBe("cancelled");
    expect(derive({ ...cancelledThenDone, brief: brief({ revision: 2 }) })).toBe("ready");
  });

  it("keeps a launch without a result running, so an ended child is not launched again", () => {
    const world = {
      board: readyBoard(),
      brief: brief(),
      upstreamStatuses: {},
      upstreamResults: [],
    };
    expect(derive({ ...world, launch: launch(1, 1) })).toBe("running");
    expect(derive({ ...world, launch: launch(1, 1), results: [result(1, 1, "failed")] })).toBe(
      "failed",
    );
  });

  it("does not let a launch override the result of the same attempt", () => {
    const status = derive({
      board: readyBoard(),
      brief: brief(),
      results: [result(1, 1, "done")],
      launch: launch(1, 1),
      upstreamStatuses: {},
      upstreamResults: [],
    });
    expect(status).toBe("done");
  });

  it("asks for production approval before it reports running", () => {
    const status = derive({
      board: board({
        finalConfirmation: confirmation,
        environment: { stage: "production" },
      }),
      brief: brief({ environment: { stage: "production" } }),
      launch: launch(1, 1),
      upstreamStatuses: {},
      upstreamResults: [],
    });
    expect(status).toBe("awaitingProductionApproval");
    expect(
      derive({
        board: board({
          finalConfirmation: confirmation,
          environment: { stage: "sandbox" },
        }),
        brief: brief({ environment: { stage: "sandbox" } }),
        launch: launch(1, 1),
        upstreamStatuses: {},
        upstreamResults: [],
      }),
    ).toBe("running");
  });

  it("does not take a generic reply as a confirmation or a production approval", () => {
    const world = { upstreamStatuses: {}, upstreamResults: [] };
    expect(
      derive({
        ...world,
        board: board({ finalConfirmation: accept("ok, continue") }),
        brief: brief(),
      }),
    ).toBe("draft");
    const production = {
      ...world,
      board: board({ finalConfirmation: confirmation, environment: { stage: "production" } }),
      brief: brief({ environment: { stage: "production" } }),
    };
    expect(derive({ ...production, approval: approval(1, "OK.") })).toBe(
      "awaitingProductionApproval",
    );
    expect(derive({ ...production, approval: approval(1) })).toBe("ready");
  });

  it("uses the brief's interview session when one is linked", () => {
    const linked = brief({ interviewSessionId: "session-1" });
    const confirmed = loadSession(
      sessionPlain([confirmedRound(1)], { finalConfirmation: confirmation }),
    );
    expect(
      derive({
        board: readyBoard(),
        brief: linked,
        upstreamStatuses: {},
        upstreamResults: [],
      }),
    ).toBe("draft");
    expect(
      derive({
        board: board(),
        brief: linked,
        session: confirmed,
        upstreamStatuses: {},
        upstreamResults: [],
      }),
    ).toBe("ready");
    expect(
      derive({
        board: readyBoard(),
        brief: linked,
        session: loadSession(
          sessionPlain([confirmedRound(1)], {
            finalConfirmation: {
              verdict: "reject",
              confirmedBy: actor,
              at,
              userReply: "Do not ship this plan.",
            },
          }),
        ),
        upstreamStatuses: {},
        upstreamResults: [],
      }),
    ).toBe("draft");
  });

  it("refuses transitions the table does not list", () => {
    for (const from of FACTORY_TASK_STATUSES) {
      const targets: readonly FactoryTaskStatus[] = FACTORY_TASK_TRANSITIONS[from];
      for (const to of FACTORY_TASK_STATUSES) {
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(targets.includes(to));
      }
    }
    expect(FACTORY_TASK_TRANSITIONS.done).toContain("ready");
    expect(FACTORY_TASK_TRANSITIONS.failed).toContain("running");
    expect(FACTORY_TASK_TRANSITIONS.blocked).toContain("running");
  });
});
