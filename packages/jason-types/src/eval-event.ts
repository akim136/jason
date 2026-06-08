// Unified eval-run event and alert event shapes shared across agents.

import type { AgentName } from "./agents.js";

// EvalRunEvent is the normalized, cross-agent eval shape downstream staging can union into.
// Per-agent raw tables keep their own columns; this is the common denominator used downstream.
export interface EvalRunEvent {
  run_id: string;
  agent: AgentName;
  /** Coarse task category, e.g. "customer-service", "email-automation". */
  task_type: string;
  /** Optional finer breakdown, e.g. finding_type or rubric dimension. */
  subtask?: string;
  /** Normalized quality score. Range is agent-specific; documented per source. */
  quality_score?: number;
  shadow_delta?: number;
  behavioral_score?: number;
  triggered_alert: boolean;
  trace_id?: string;
  // Raw customer identifier; hashed before storage.
  customer_id?: string;
  created_at: string;
}

/** Severity of an alert raised by threshold checks. */
export type AlertSeverity = "info" | "warn" | "critical";

// AlertEvent describes a threshold breach raised by a threshold-check job.
// Defined here so producers and the warehouse share one contract.
export interface AlertEvent {
  alert_id: string;
  /** Which check fired, e.g. "cost_spike", "quality_drop", "alert_spike". */
  check: string;
  /** Scope the check ran against, e.g. an agent name or a surface. */
  scope: string;
  agent?: AgentName;
  severity: AlertSeverity;
  /** Observed value that breached the threshold. */
  value: number;
  /** Threshold that was breached. */
  threshold: number;
  created_at: string;
}
