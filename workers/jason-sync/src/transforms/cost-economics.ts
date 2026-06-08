// Cost Economics transform: raw llm_calls -> staging view -> cost mart. Versioned SQL kept as
// template strings because Workers have no runtime filesystem (no SQL files to read at runtime).

// Normalized view over the raw call log: derives model_family and cache hit rate, 90-day window.
export const STG_LLM_CALLS = `
CREATE OR REPLACE VIEW jason_staging.stg_llm_calls AS
SELECT
  call_id,
  agent,
  surface,
  model,
  CASE
    WHEN LOWER(model) LIKE '%sonnet%' THEN 'sonnet'
    WHEN LOWER(model) LIKE '%haiku%' THEN 'haiku'
    WHEN LOWER(model) LIKE '%opus%' THEN 'opus'
    ELSE 'other'
  END AS model_family,
  prompt_tokens,
  completion_tokens,
  cache_creation_tokens,
  cache_read_tokens,
  SAFE_DIVIDE(COALESCE(cache_read_tokens, 0), NULLIF(prompt_tokens, 0)) AS cache_hit_rate,
  cost_usd,
  latency_ms,
  status,
  error_class,
  trace_id,
  created_at
FROM jason_raw.llm_calls
WHERE status IS NOT NULL
  AND created_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 90 DAY)
`;

// Daily cost/latency aggregates by agent, model family, and surface. Partitioned + clustered
// so the table stays cheap to build and query.
export const MART_COST_ECONOMICS = `
CREATE OR REPLACE TABLE jason_marts.mart_cost_economics
PARTITION BY call_date
CLUSTER BY agent, model_family
AS
SELECT
  DATE(created_at) AS call_date,
  agent,
  model_family,
  surface,
  COUNT(*) AS call_count,
  SUM(prompt_tokens) AS prompt_tokens,
  SUM(completion_tokens) AS completion_tokens,
  SUM(cache_read_tokens) AS cache_read_tokens,
  AVG(cache_hit_rate) AS avg_cache_hit_rate,
  SUM(cost_usd) AS cost_usd,
  AVG(latency_ms) AS avg_latency_ms,
  APPROX_QUANTILES(latency_ms, 100)[OFFSET(50)] AS p50_latency_ms,
  APPROX_QUANTILES(latency_ms, 100)[OFFSET(95)] AS p95_latency_ms,
  COUNTIF(status != 'ok') AS error_count,
  SAFE_DIVIDE(COUNTIF(status != 'ok'), COUNT(*)) AS error_rate
FROM jason_staging.stg_llm_calls
GROUP BY call_date, agent, model_family, surface
`;

// Compact 30-day read of the mart, shaped for the dashboard (cached to KV).
export const SELECT_DASHBOARD = `
SELECT
  FORMAT_DATE('%Y-%m-%d', call_date) AS call_date,
  agent,
  model_family,
  surface,
  call_count,
  prompt_tokens,
  completion_tokens,
  cache_read_tokens,
  ROUND(avg_cache_hit_rate, 4) AS avg_cache_hit_rate,
  ROUND(cost_usd, 6) AS cost_usd,
  ROUND(avg_latency_ms) AS avg_latency_ms,
  p50_latency_ms,
  p95_latency_ms,
  error_count,
  ROUND(error_rate, 4) AS error_rate
FROM jason_marts.mart_cost_economics
WHERE call_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY)
ORDER BY call_date DESC, cost_usd DESC
`;
