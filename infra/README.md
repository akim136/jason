# infra

Infrastructure-as-code and one-time setup for the Jason GCP project.

- `bigquery/` BigQuery DDL: `datasets.sql` (datasets), `raw_tables.sql` (raw schema, the source
  of truth), and `seed.sql` (optional synthetic rows for the real pipeline).
- `gcp/` least-privilege service-account provisioning script.

New to GCP? The Quickstart in the root [`README.md`](../README.md) walks through installing the
SDK, creating the project, and running everything here in order.
