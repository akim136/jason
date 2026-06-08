-- Optional synthetic seed for the *real* pipeline: load a handful of content-free rows straight
-- into the raw layer so you can run the transforms and see the dashboard against BigQuery without
-- wiring up a live agent. Run datasets.sql + raw_tables.sql first, then:
--   bq query --use_legacy_sql=false < infra/bigquery/seed.sql
--
-- For a zero-infrastructure preview, you don't need this at all — run `pnpm demo` instead.
-- These identifiers are already HMAC-shaped placeholders; there is no real PII here.

INSERT INTO jason_raw.llm_calls
  (call_id, agent, surface, model, prompt_tokens, completion_tokens,
   cache_creation_tokens, cache_read_tokens, cost_usd, latency_ms, status,
   error_class, request_id, trace_id, user_id_hash, created_at)
VALUES
  ('call-0001', 'example-agent', 'api',     'claude-sonnet-4-6', 1200, 240, 0, 400, 0.0061, 1380, 'ok',    NULL, 'req-0001', 'trace-0001', 'u_3f2a91c4e7', TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)),
  ('call-0002', 'example-agent', 'chat',    'claude-haiku-4-5',   640, 120, 0, 180, 0.0009,  610, 'ok',    NULL, 'req-0002', 'trace-0002', 'u_8b1d77a012', TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)),
  ('call-0003', 'example-agent', 'api',     'claude-opus-4-8',   2100, 520, 0, 900, 0.0405, 2550, 'ok',    NULL, 'req-0003', 'trace-0003', 'u_3f2a91c4e7', TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 2 DAY)),
  ('call-0004', 'example-agent', 'webhook', 'claude-sonnet-4-6', 1500, 300, 0, 500, 0.0078, 1460, 'error', 'rate_limit', 'req-0004', 'trace-0004', 'u_d09e33fb55', TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 2 DAY)),
  ('call-0005', 'example-agent', 'batch',   'claude-haiku-4-5',   800, 160, 0, 240, 0.0011,  690, 'ok',    NULL, 'req-0005', 'trace-0005', 'u_8b1d77a012', TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 3 DAY));

INSERT INTO jason_raw.example_agent_runs
  (run_id, agent, surface, model, quality_score, was_escalated, user_id_hash,
   latency_ms, cost_usd, created_at)
VALUES
  ('run-0001', 'example-agent', 'api',     'claude-sonnet-4-6', 0.88, FALSE, 'u_3f2a91c4e7', 1380, 0.0061, TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)),
  ('run-0002', 'example-agent', 'chat',    'claude-haiku-4-5',  0.74, TRUE,  'u_8b1d77a012',  610, 0.0009, TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)),
  ('run-0003', 'example-agent', 'api',     'claude-opus-4-8',   0.93, FALSE, 'u_3f2a91c4e7', 2550, 0.0405, TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 2 DAY)),
  ('run-0004', 'example-agent', 'webhook', 'claude-sonnet-4-6', 0.41, TRUE,  'u_d09e33fb55', 1460, 0.0078, TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 2 DAY)),
  ('run-0005', 'example-agent', 'batch',   'claude-haiku-4-5',  0.81, FALSE, 'u_8b1d77a012',  690, 0.0011, TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 3 DAY));
