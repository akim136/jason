// Quality + incident transforms over example_agent_runs (per-run quality_score + escalation).
// Generic: works for any agent that writes rows to jason_raw.example_agent_runs.

// Daily quality aggregates by agent / surface / model.
export const MART_QUALITY = `
CREATE OR REPLACE TABLE jason_marts.mart_quality
PARTITION BY run_date
CLUSTER BY agent, surface
AS
SELECT
  DATE(created_at) AS run_date,
  agent,
  surface,
  model,
  COUNT(*) AS run_count,
  AVG(quality_score) AS avg_quality,
  SAFE_DIVIDE(COUNTIF(was_escalated), COUNT(*)) AS escalation_rate
FROM jason_raw.example_agent_runs
GROUP BY run_date, agent, surface, model
`;

// Daily incident signals: escalations and low-quality runs.
export const MART_INCIDENTS = `
CREATE OR REPLACE TABLE jason_marts.mart_incidents
PARTITION BY run_date
AS
SELECT
  DATE(created_at) AS run_date,
  COUNT(*) AS total_runs,
  COUNTIF(was_escalated) AS escalations,
  COUNTIF(quality_score < 0.5) AS low_quality,
  SAFE_DIVIDE(COUNTIF(was_escalated), COUNT(*)) AS escalation_rate
FROM jason_raw.example_agent_runs
GROUP BY run_date
`;

export const SELECT_QUALITY = `
SELECT
  FORMAT_DATE('%Y-%m-%d', run_date) AS run_date,
  agent,
  surface,
  model,
  run_count,
  ROUND(avg_quality, 3) AS avg_quality,
  ROUND(escalation_rate, 3) AS escalation_rate
FROM jason_marts.mart_quality
WHERE run_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY)
ORDER BY run_date DESC, run_count DESC
`;

export const SELECT_INCIDENTS = `
SELECT
  FORMAT_DATE('%Y-%m-%d', run_date) AS run_date,
  total_runs,
  escalations,
  low_quality,
  ROUND(escalation_rate, 3) AS escalation_rate
FROM jason_marts.mart_incidents
WHERE run_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 90 DAY)
ORDER BY run_date DESC
`;
