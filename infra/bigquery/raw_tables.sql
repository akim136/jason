-- jason raw-layer tables. Run datasets.sql first.
-- Invoke with: bq query --use_legacy_sql=false < infra/bigquery/raw_tables.sql
--
-- SECURITY: these schemas are content-free by design. No prompt or completion text, and no raw
-- customer identifiers. Identifiers are stored only as HMAC-SHA-256 hashes (the *_hash columns).
-- This file is the source of truth for the raw schema; do not embed it inline in TypeScript.

-- Universal LLM call log: every agent logs one row per Claude/LLM API call via @jason/client.
-- This is the backbone table — cost, tokens, latency, and model for the whole fleet.
CREATE TABLE IF NOT EXISTS jason_raw.llm_calls (
  call_id STRING NOT NULL,
  agent STRING NOT NULL,
  surface STRING,
  model STRING NOT NULL,
  prompt_tokens INT64,
  completion_tokens INT64,
  cache_creation_tokens INT64,
  cache_read_tokens INT64,
  cost_usd FLOAT64,
  latency_ms INT64,
  status STRING NOT NULL,
  error_class STRING,
  request_id STRING,
  trace_id STRING,
  user_id_hash STRING,
  created_at TIMESTAMP NOT NULL,
  ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP() NOT NULL
)
PARTITION BY DATE(created_at)
CLUSTER BY agent, model
OPTIONS (
  partition_expiration_days = 90,
  description = 'Real-time LLM call telemetry from all agents. No prompt or completion content.'
);

-- Example per-agent run table. One row per agent run/turn, with a quality score and an
-- escalation flag. Mirror this per agent you onboard (drop content columns, hash identifiers).
-- created_at is whatever your agent stores; the syncer converts it to a TIMESTAMP.
CREATE TABLE IF NOT EXISTS jason_raw.example_agent_runs (
  run_id STRING NOT NULL,
  agent STRING NOT NULL,
  surface STRING,
  model STRING,
  quality_score FLOAT64,
  was_escalated BOOL,
  user_id_hash STRING,
  latency_ms INT64,
  cost_usd FLOAT64,
  created_at TIMESTAMP NOT NULL,
  ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP() NOT NULL
)
PARTITION BY DATE(created_at)
CLUSTER BY agent, surface
OPTIONS (partition_expiration_days = 90);
