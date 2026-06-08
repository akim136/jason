// Contract every per-agent syncer implements. A syncer declares one or more tables to copy
// from a D1 database into a BigQuery raw table, with row transforms that drop content and
// hash identifiers before anything leaves the worker.

import type { AgentName } from "@jason/client";
import type { Env } from "../env.js";

export interface TransformContext {
  /** Hashes a raw identifier with the configured salt. Use for any T3 customer id. */
  hashId: (rawId: string) => Promise<string>;
}

export interface SyncTable {
  /** Which D1 binding to read from, e.g. "AGENT_DB". */
  d1Binding: keyof Env;
  /** Source table name in D1. */
  d1Table: string;
  /** Destination table in jason_raw. */
  bqTable: string;
  /** Column used for both ordering and the high-watermark. */
  watermarkField: string;
  /**
   * Type of the watermark column. The orchestrator binds the stored watermark with this
   * type so a numeric D1 column (e.g. the agent's integer epoch created_at) is not compared
   * against a text param, which SQLite type affinity would always evaluate false.
   */
  watermarkType: "number" | "string";
  /**
   * SQL with a single `?` placeholder bound to the last watermark (exclusive), ordered by
   * the watermark field ascending. The orchestrator appends LIMIT. Parameter binding is used
   * rather than string interpolation to avoid injection and SQLite affinity surprises.
   */
  selectQuery: () => string;
  /** Maps a raw D1 row to a content-free, hashed BigQuery row. */
  transformRow: (
    row: Record<string, unknown>,
    ctx: TransformContext,
  ) => Promise<Record<string, unknown>>;
}

export interface SyncerInterface {
  agentName: AgentName;
  tables: SyncTable[];
}
