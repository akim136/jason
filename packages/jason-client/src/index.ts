// Public API for @jason/client.

export { JasonClient } from "./client.js";
export type { JasonClientConfig } from "./client.js";

// Lower-level helpers, used by the jason-sync worker for batch D1 to BigQuery loads.
// loadRows is the free batch path; insertRows is the streaming path (kept for real-time use).
export { insertRows, loadRows, runQuery } from "./bigquery.js";
export type {
  InsertRowsOptions,
  InsertResult,
  RowError,
  InsertError,
  LoadRowsOptions,
  RunQueryOptions,
  QueryRow,
  QueryValue,
} from "./bigquery.js";
export { getAccessToken } from "./gcp-auth.js";
export { hashCustomerId } from "./hash.js";
export { redactPII } from "./redaction.js";
export type { RedactionResult } from "./redaction.js";

export type {
  LLMCallEvent,
  LLMCallStatus,
  EvalRunEvent,
  AlertEvent,
  AlertSeverity,
  AgentName,
} from "./types.js";
