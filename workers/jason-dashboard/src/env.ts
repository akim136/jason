// Environment bindings for the jason-dashboard worker.

export interface Env {
  /** Shared KV namespace; jason-sync writes mart:cost_economics here. */
  JASON_KV: KVNamespace;
  /** Bearer/query token required to view the dashboard. */
  DASHBOARD_TOKEN: string;
}
