import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const startOfDay = (ms) => new Date(ms).setHours(0, 0, 0, 0);
const none = (v) => v === null || v === undefined || v === "None";

const MODEL_NAMES = [
  [
    /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/,
    (m) => `${cap(m[1])} ${m[2]}${m[3] ? `.${m[3]}` : ""}`,
  ],
  [
    /^gpt-([\d.]+)(?:-(\w+))?/,
    (m) => `GPT-${m[1]}${m[2] ? ` ${cap(m[2])}` : ""}`,
  ],
  [
    /^gemini-([\d.]+)(?:-(\w+))?/,
    (m) => `Gemini ${m[1]}${m[2] ? ` ${cap(m[2])}` : ""}`,
  ],
];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export function modelName(id) {
  if (!id) return "";
  for (const [re, fmt] of MODEL_NAMES) {
    const m = id.match(re);
    if (m) return fmt(m);
  }
  return id;
}
const providerOf = (instance, model = "") =>
  /claude/i.test(instance) || /^claude/.test(model)
    ? "claude"
    : /antigravity|gemini/i.test(instance) || /^gemini/.test(model)
      ? "gemini"
      : /codex|openai/i.test(instance) || /^gpt/.test(model)
        ? "chatgpt"
        : instance || "other";

function openState(t3dir) {
  const file = path.join(t3dir, "userdata", "statev2.sqlite");
  if (!existsSync(file)) throw new Error("T3 Code state not found");
  return new DatabaseSync(file, { readOnly: true });
}

export function environmentId(t3dir) {
  try {
    return readFileSync(
      path.join(t3dir, "userdata", "environment-id"),
      "utf8",
    ).trim();
  } catch {
    return "";
  }
}

/**
 * Threads that are still open (not settled), plus counts.
 * `machine` is stamped on every thread so the board can say where it runs.
 */
export function readThreads(t3dir, machine) {
  const db = openState(t3dir);
  try {
    const env = environmentId(t3dir);
    const rows = db
      .prepare(
        `SELECT t.thread_id AS id, t.title, t.payload_json AS payload, t.created_at AS createdAt,
                t.updated_at AS updatedAt, p.title AS project, p.workspace_root AS root,
                (SELECT r.status FROM orchestration_v2_projection_runs r
                  WHERE r.thread_id = t.thread_id ORDER BY r.ordinal DESC LIMIT 1) AS runStatus
           FROM orchestration_v2_projection_threads t
           LEFT JOIN projection_projects p ON p.project_id = t.project_id
          WHERE t.deleted_at IS NULL AND t.archived_at IS NULL`,
      )
      .all();

    let pending = new Set();
    try {
      pending = new Set(
        db
          .prepare(
            `SELECT thread_id FROM orchestration_v2_projection_runtime_requests WHERE status = 'pending'`,
          )
          .all()
          .map((r) => r.thread_id),
      );
    } catch {
      /* table moved: treat nothing as waiting */
    }

    const today = startOfDay(Date.now());
    const startedByDay = {};
    const projects = [];
    const threads = [];
    let settledTotal = 0;
    let startedToday = 0;

    for (const r of rows) {
      let p = {};
      try {
        p = JSON.parse(r.payload);
      } catch {
        /* keep defaults */
      }
      const createdAt = Date.parse(r.createdAt);
      const parentId = none(p.lineage?.parentThreadId)
        ? undefined
        : p.lineage.parentThreadId;
      if (!parentId) {
        const day = startOfDay(createdAt);
        startedByDay[day] = (startedByDay[day] ?? 0) + 1;
        if (day === today) startedToday++;
      }
      const settled = none(p.settledOverride)
        ? !none(p.settledAt)
        : p.settledOverride === "settled";
      if (settled) {
        if (!parentId) settledTotal++;
        continue;
      }
      const running = ["running", "starting", "queued", "preparing"].includes(
        r.runStatus,
      );
      const waiting = pending.has(r.id);
      // A sub-agent that has finished is noise; its parent carries the result.
      if (parentId && !running && !waiting) continue;
      const model = p.modelSelection?.model ?? "";
      const isScratch = /\.t3\/scratch$/.test(r.root ?? "");
      threads.push({
        id: `${machine}:${r.id}`,
        title: r.title || "Untitled",
        project: isScratch ? "Scratch" : r.project || "No project",
        provider: providerOf(p.providerInstanceId ?? "", model),
        model: modelName(model),
        status: waiting ? "waiting" : running ? "running" : "finished",
        settled: false,
        startedAt: createdAt,
        updatedAt: Date.parse(r.updatedAt),
        note: waiting
          ? "Needs your answer"
          : r.runStatus === "failed"
            ? "Last run failed"
            : undefined,
        parentId: parentId ? `${machine}:${parentId}` : undefined,
        tokens: 0,
        machine,
        url: env ? `https://app.t3.codes/threads/${env}/${r.id}` : undefined,
      });
    }

    // A thread whose sub-agents are still working is itself still running.
    const byId = new Map(threads.map((t) => [t.id, t]));
    for (const t of threads) {
      const parent =
        t.parentId && t.status === "running" ? byId.get(t.parentId) : undefined;
      if (parent && parent.status === "finished") {
        parent.status = "running";
        parent.note = undefined;
      }
    }

    for (const r of db
      .prepare(
        `SELECT title, workspace_root AS root FROM projection_projects WHERE deleted_at IS NULL`,
      )
      .all()) {
      projects.push({
        title: /\.t3\/scratch$/.test(r.root ?? "") ? "Scratch" : r.title,
        root: r.root,
      });
    }
    return { threads, settledTotal, startedToday, startedByDay, projects };
  } finally {
    db.close();
  }
}
