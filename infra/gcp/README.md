# GCP service account setup

`setup-gcp.sh` provisions the `jason-sync` service account with least-privilege BigQuery
access. Run it after the BigQuery datasets exist (run `bigquery/datasets.sql` and
`bigquery/raw_tables.sql` first).

## What it does

1. Creates `jason-sync@<project>.iam.gserviceaccount.com`.
2. Grants `roles/bigquery.dataEditor` on the `jason_raw`, `jason_staging`, and `jason_marts`
   datasets only, not project-wide (the worker loads raw rows and builds the marts).
3. Grants `roles/bigquery.jobUser` at the project level (required to run load/query jobs).
4. Creates a key at `~/.secrets/jason-sync-key.json` (mode 600, outside the repo).

It deliberately does not grant `dataViewer`: reads happen through separate user accounts, not
the sync service account.

## Run

```bash
bash infra/gcp/setup-gcp.sh            # reads GCP_PROJECT_ID from .env
# or
bash infra/gcp/setup-gcp.sh jason-llm-ops-123456
```

The script is idempotent: it skips the service account and key if they already exist, and
the IAM bindings are safe to re-apply.

## Hardening: Workload Identity Federation

The generated JSON key is a long-lived credential, the most common cloud breach vector. For a
stronger setup, replace it with Workload Identity Federation so Cloudflare Workers exchange a
short-lived OIDC token for a GCP access token, eliminating the key. Until then, rotate the key
on a schedule (`gcloud iam service-accounts keys create/delete`).
