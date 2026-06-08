// Event and status types for a single LLM API call logged to jason_raw.llm_calls.

import type { AgentName } from "./agents.js";

/** Terminal status of an LLM call. Mirrors jason_raw.llm_calls.status. */
export type LLMCallStatus = "ok" | "rate_limited" | "error" | "timeout";

// Field names are snake_case to map 1:1 onto the BigQuery columns. This deliberate choice
// keeps the event-to-row transform trivial and reduces mapping bugs.
export interface LLMCallEvent {
  call_id: string;
  agent: AgentName;
  /** Logical call site, e.g. "draft", "classify", "guardrail", "judge". */
  surface?: string;
  model: string;
  prompt_tokens?: number;
  completion_tokens?: number;
  cache_creation_tokens?: number;
  cache_read_tokens?: number;
  cost_usd?: number;
  latency_ms?: number;
  status: LLMCallStatus;
  error_class?: string;
  /** Anthropic request_id, for cross-referencing provider-side logs. */
  request_id?: string;
  /** Optional correlation id across a multi-step run. */
  trace_id?: string;
  // Raw customer identifier. jason-client hashes this with HMAC-SHA-256 plus salt before
  // anything reaches BigQuery; the raw value is never stored.
  customer_id?: string;
  /** ISO 8601 timestamp of when the call occurred. */
  created_at: string;

  // The two fields below are accepted ONLY by the opt-in logSample() path, which redacts
  // them and routes to jason_samples. They must never be written to jason_raw. They exist
  // on the type so callers can pass a full event object to logSample without reshaping.
  prompt_text?: string;
  completion_text?: string;
}
