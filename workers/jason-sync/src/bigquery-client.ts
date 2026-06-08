// Thin wrapper around @jason/client for the sync worker. Uses free batch load jobs (not
// streaming inserts) so ingestion stays inside the BigQuery free tier. Fetches one access
// token per run. A load job is atomic, so a successful insert means the whole batch landed.

import { getAccessToken, loadRows } from "@jason/client";
import type { Env } from "./env.js";

const RAW_DATASET = "jason_raw";

export class BigQueryClient {
  private token: string | null = null;

  constructor(private readonly env: Env) {}

  private async accessToken(): Promise<string> {
    if (this.token !== null) return this.token;
    const token = await getAccessToken(this.env.GCP_SERVICE_ACCOUNT_KEY);
    this.token = token;
    return token;
  }

  // Loads rows into jason_raw.<table> via a batch load job. Throws if the job fails so the
  // caller can avoid advancing the watermark past a failed batch. Stamps ingested_at on every
  // row because load jobs, unlike streaming inserts, do not apply column DEFAULT values.
  async insert(table: string, rows: Record<string, unknown>[]): Promise<void> {
    if (rows.length === 0) return;
    const ingested_at = new Date().toISOString();
    await loadRows({
      projectId: this.env.GCP_PROJECT_ID,
      datasetId: RAW_DATASET,
      tableId: table,
      rows: rows.map((r) => ({ ...r, ingested_at })),
      accessToken: await this.accessToken(),
    });
  }
}
