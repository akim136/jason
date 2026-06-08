// Example syncer. Copy this per agent you onboard. It mirrors two D1 tables into BigQuery:
//   llm_calls  -> jason_raw.llm_calls          (the universal per-call cost/latency log)
//   agent_runs -> jason_raw.example_agent_runs  (per-run quality + escalation)
// All content is dropped and identifiers are hashed before anything leaves the worker. This
// template assumes the source D1 stores created_at as epoch SECONDS; adjust if yours differs.

import type { SyncerInterface, TransformContext } from "./_interface.js";

// D1 stores booleans as integer 0/1; normalize to a real boolean for BigQuery BOOL.
function toBool(value: unknown): boolean | null {
  if (value === null || value === undefined) return null;
  return value === 1 || value === true;
}

// Epoch seconds -> ISO 8601 string (BigQuery TIMESTAMP accepts it).
function epochSecondsToIso(value: unknown): string {
  return new Date(Number(value) * 1000).toISOString();
}

async function hashIfPresent(
  value: unknown,
  ctx: TransformContext,
): Promise<string | null> {
  if (value === null || value === undefined || value === "") return null;
  return ctx.hashId(String(value));
}

const AGENT = "example-agent";

export const exampleAgentSyncer: SyncerInterface = {
  agentName: AGENT,
  tables: [
    // Universal per-call telemetry. Content-free at the source.
    {
      d1Binding: "AGENT_DB",
      d1Table: "llm_calls",
      bqTable: "llm_calls",
      watermarkField: "created_at",
      watermarkType: "number",
      selectQuery: () =>
        `SELECT call_id, surface, model, prompt_tokens, completion_tokens,
                cache_creation_tokens, cache_read_tokens, cost_usd, latency_ms, status,
                error_class, request_id, trace_id, user_id, created_at
         FROM llm_calls
         WHERE created_at > ?
         ORDER BY created_at ASC`,
      transformRow: async (row, ctx) => ({
        call_id: row.call_id,
        agent: AGENT,
        surface: row.surface ?? null,
        model: row.model,
        prompt_tokens: row.prompt_tokens ?? null,
        completion_tokens: row.completion_tokens ?? null,
        cache_creation_tokens: row.cache_creation_tokens ?? null,
        cache_read_tokens: row.cache_read_tokens ?? null,
        cost_usd: row.cost_usd ?? null,
        latency_ms: row.latency_ms ?? null,
        status: row.status,
        error_class: row.error_class ?? null,
        request_id: row.request_id ?? null,
        trace_id: row.trace_id ?? null,
        user_id_hash: await hashIfPresent(row.user_id, ctx),
        created_at: epochSecondsToIso(row.created_at),
      }),
    },
    // Per-run quality + escalation. Drop any reply/content columns at the SELECT.
    {
      d1Binding: "AGENT_DB",
      d1Table: "agent_runs",
      bqTable: "example_agent_runs",
      watermarkField: "created_at",
      watermarkType: "number",
      selectQuery: () =>
        `SELECT id, surface, model, quality_score, was_escalated, user_id, latency_ms,
                cost_usd, created_at
         FROM agent_runs
         WHERE created_at > ?
         ORDER BY created_at ASC`,
      transformRow: async (row, ctx) => ({
        run_id: row.id,
        agent: AGENT,
        surface: row.surface ?? null,
        model: row.model ?? null,
        quality_score: row.quality_score ?? null,
        was_escalated: toBool(row.was_escalated),
        user_id_hash: await hashIfPresent(row.user_id, ctx),
        latency_ms: row.latency_ms ?? null,
        cost_usd: row.cost_usd ?? null,
        created_at: epochSecondsToIso(row.created_at),
      }),
    },
  ],
};
