-- Jason BigQuery datasets. Run this before raw_tables.sql.
-- Invoke with: bq query --use_legacy_sql=false < infra/bigquery/datasets.sql
-- The target project comes from your active gcloud config (gcloud config set project ...).

CREATE SCHEMA IF NOT EXISTS jason_raw
OPTIONS (description = 'Direct, content-free dumps from agent D1 databases. Partitioned by date.');

CREATE SCHEMA IF NOT EXISTS jason_samples
OPTIONS (description = 'Opt-in, PII-redacted prompt/completion samples. Short retention.');

CREATE SCHEMA IF NOT EXISTS jason_staging
OPTIONS (description = 'Staging views, rebuilt by the code-first transform on every sync.');

CREATE SCHEMA IF NOT EXISTS jason_marts
OPTIONS (description = 'Business-facing aggregations cached to KV for the dashboard.');
