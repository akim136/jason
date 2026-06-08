# Architecture

Jason is a thin, content-free telemetry pipeline that turns "every agent makes LLM calls" into a
shared warehouse, while staying inside free tiers. This document covers the data flow and the
design decisions behind each layer.

## Data flow

```
agent D1  ─▶  jason_raw  ─▶  jason_staging  ─▶  jason_marts  ─▶  KV  ─▶  dashboard
   (1)          (2)             (3)              (4)            (5)        (6)
```

1. **Agent D1.** Each agent logs one content-free row per LLM call (and, optionally, one row per
   run) to its own D1 database via `@jason/client`. Content is dropped and identifiers are hashed
   *before* the row is buffered, so D1 itself never holds prompts or raw ids.
2. **`jason_raw`.** `jason-sync` reads new D1 rows since the last watermark, reshapes them, and
   loads them into the raw layer with a free BigQuery **batch load job**. `llm_calls` is the
   universal backbone table; `example_agent_runs` is the per-agent table you clone per agent.
3. **`jason_staging`.** A `CREATE OR REPLACE VIEW` normalizes the raw call log: it derives
   `model_family` from the model string, computes a cache-hit rate, and bounds the window to 90
   days. Views are free and always current.
4. **`jason_marts`.** `CREATE OR REPLACE TABLE` statements roll the staging view up into daily,
   clustered mart tables: cost economics (by agent/model-family/surface), quality (avg score and
   escalation rate), and incidents (daily escalations and low-quality runs).
5. **KV.** After building each mart, `jason-sync` runs a compact `SELECT` and writes the result
   JSON to a Cloudflare KV key (`mart:cost_economics`, `mart:quality`, `mart:incidents`).
6. **Dashboard.** The dashboard worker reads those KV keys and renders Chart.js client-side. It
   makes **no** BigQuery calls at request time.

## Design decisions

### Load jobs, not streaming inserts

BigQuery streaming inserts (`insertAll`) bill per byte and keep a streaming buffer. Batch **load
jobs are free**. Jason syncs on a schedule rather than in real time specifically so it can use
free load jobs. The client library still exposes a streaming `insertRows` path (used for the
opt-in sample dataset and tests), but the bulk pipeline goes through `loadRows`.

### Code-first transforms (no dbt, no runtime SQL files)

Cloudflare Workers have no runtime filesystem, so the transform SQL lives as versioned template
strings in `workers/jason-sync/src/transforms/`. This keeps the entire pipeline inside one Worker
with no extra service to run or pay for. The SQL is plain BigQuery standard SQL and stays portable
to a tool like dbt later if the project ever outgrows a single Worker.

### KV-cached dashboard = zero query-time BigQuery

The most common way to blow a BigQuery free tier is an interactive dashboard that queries on every
page load. Jason computes marts exactly once per sync and caches the finished slices to KV. The
dashboard reads KV only. A thousand dashboard refreshes cost zero BigQuery query bytes, and the
dashboard stays fast because there is no warehouse round-trip.

### Watermark-based incremental sync

Each (agent, table) pair tracks a high-watermark in KV (`created_at`, numeric or ISO). Each run
pulls only rows past the watermark, loads them, and advances the watermark **only after a
confirmed load**. Load jobs are atomic, so a batch lands fully or not at all. A crash between a
successful load and the watermark write can re-load one batch on the next run; downstream marts
are built with `CREATE OR REPLACE`, so a duplicated raw batch does not corrupt the marts.

### Failure isolation

A per-table sync failure is logged and (optionally) posted to Slack, but does not advance that
table's watermark and does not stop the other tables. The transform step is wrapped so its
failures never propagate past the handler. The nightly run is therefore self-healing: the next
run retries from the last good point.

### Trigger via GitHub Actions

The Cloudflare free plan caps a worker at 5 cron triggers. Rather than spend one, the nightly run
is driven by GitHub Actions (free, unlimited schedules) hitting an authenticated `POST /sync`
endpoint with a bearer token. The Worker keeps a `scheduled()` handler too, so it can move back to
a native cron if a slot frees up.

### One universal table + one per-agent table

`jason_raw.llm_calls` has the same shape for every agent, which is what makes fleet-wide cost and
latency analysis a single `GROUP BY`. Anything agent-specific (a quality score, an escalation
flag, a domain outcome) goes in a per-agent table modeled on `example_agent_runs`. Onboarding an
agent is: clone the example syncer, point it at the agent's D1 tables, add it to the `SYNCERS`
array.

## Privacy boundaries

The trust boundary is the agent process. By the time a row is buffered, content is already gone
and identifiers are already hashed, so every layer downstream (D1, the sync worker, BigQuery, KV,
the dashboard) only ever holds content-free, hashed data. The one exception is the explicit,
off-by-default `logSample({ redact: true })` path, which runs PII redaction and writes to a
separate short-retention dataset that is never joined into the main marts.
