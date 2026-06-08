// BigQuery writes. Two paths: insertRows (streaming tabledata.insertAll, low latency, small
// per-GB cost) and loadRows (free batch load job). Both retry on 5xx/429 with exponential
// backoff (3 attempts) and work in Cloudflare Workers and Node.

export interface InsertRowsOptions {
  projectId: string;
  datasetId: string;
  tableId: string;
  rows: Array<{ insertId: string; json: Record<string, unknown> }>;
  accessToken: string;
}

export interface InsertError {
  reason?: string;
  message?: string;
}

export interface RowError {
  index: number;
  errors: InsertError[];
}

export interface InsertResult {
  errors?: InsertError[];
  insertErrors?: RowError[];
}

const MAX_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function insertRows(
  opts: InsertRowsOptions,
): Promise<InsertResult> {
  const { projectId, datasetId, tableId, rows, accessToken } = opts;
  if (rows.length === 0) return {};

  const url = `https://bigquery.googleapis.com/bigquery/v2/projects/${projectId}/datasets/${datasetId}/tables/${tableId}/insertAll`;
  const payload = JSON.stringify({
    kind: "bigquery#tableDataInsertAllRequest",
    skipInvalidRows: false,
    ignoreUnknownValues: false,
    rows: rows.map((r) => ({ insertId: r.insertId, json: r.json })),
  });

  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: payload,
      });

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`BigQuery insert HTTP ${res.status}`);
        if (attempt < MAX_ATTEMPTS) {
          await sleep(2 ** (attempt - 1) * 250);
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        const detail = await res.text();
        throw new Error(`BigQuery insert failed (${res.status}): ${detail}`);
      }

      const json = (await res.json()) as {
        insertErrors?: RowError[];
      };
      const result: InsertResult = {};
      if (json.insertErrors) result.insertErrors = json.insertErrors;
      return result;
    } catch (err) {
      lastError = err;
      // Network-level failures are retryable; surface other errors immediately.
      const retryable =
        err instanceof Error && /HTTP 5|HTTP 429|fetch|network/i.test(err.message);
      if (attempt < MAX_ATTEMPTS && retryable) {
        await sleep(2 ** (attempt - 1) * 250);
        continue;
      }
      throw lastError;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("BigQuery insert failed");
}

const LOAD_BOUNDARY = "jason_load_boundary_8c2f1a9d4e6b";

export interface LoadRowsOptions {
  projectId: string;
  datasetId: string;
  tableId: string;
  rows: Array<Record<string, unknown>>;
  accessToken: string;
  /** Max time to wait for the load job to finish. Default 60000 ms. */
  pollTimeoutMs?: number;
  /** Delay between job status polls. Default 1000 ms. */
  pollIntervalMs?: number;
}

interface BqJob {
  jobReference?: { jobId?: string; location?: string };
  status?: {
    state?: string;
    errorResult?: { message?: string; reason?: string };
    errors?: Array<{ message?: string; reason?: string }>;
  };
}

// Loads rows into BigQuery via a batch load job. Load jobs are free (you pay only for storage
// and queries) and atomic per job. Suited to batch syncs; capped at 1,500 loads per table per
// day, so do NOT use this for high-frequency real-time logging (use insertRows there).
export async function loadRows(opts: LoadRowsOptions): Promise<void> {
  const { projectId, datasetId, tableId, rows, accessToken } = opts;
  if (rows.length === 0) return;

  const ndjson = rows.map((r) => JSON.stringify(r)).join("\n");
  const jobConfig = {
    configuration: {
      load: {
        destinationTable: { projectId, datasetId, tableId },
        sourceFormat: "NEWLINE_DELIMITED_JSON",
        writeDisposition: "WRITE_APPEND",
        createDisposition: "CREATE_NEVER",
        ignoreUnknownValues: false,
      },
    },
  };
  const body =
    `--${LOAD_BOUNDARY}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(jobConfig)}\r\n` +
    `--${LOAD_BOUNDARY}\r\n` +
    `Content-Type: application/octet-stream\r\n\r\n` +
    `${ndjson}\r\n` +
    `--${LOAD_BOUNDARY}--`;

  const uploadUrl = `https://bigquery.googleapis.com/upload/bigquery/v2/projects/${projectId}/jobs?uploadType=multipart`;

  let lastError: unknown;
  let job: BqJob | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": `multipart/related; boundary=${LOAD_BOUNDARY}`,
        },
        body,
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`BigQuery load submit HTTP ${res.status}`);
        if (attempt < MAX_ATTEMPTS) {
          await sleep(2 ** (attempt - 1) * 250);
          continue;
        }
        throw lastError;
      }
      if (!res.ok) {
        const detail = await res.text();
        throw new Error(`BigQuery load submit failed (${res.status}): ${detail}`);
      }
      job = (await res.json()) as BqJob;
      break;
    } catch (err) {
      lastError = err;
      const retryable =
        err instanceof Error && /HTTP 5|HTTP 429|fetch|network/i.test(err.message);
      if (attempt < MAX_ATTEMPTS && retryable) {
        await sleep(2 ** (attempt - 1) * 250);
        continue;
      }
      throw lastError;
    }
  }
  if (job === null) {
    throw lastError instanceof Error
      ? lastError
      : new Error("BigQuery load submit failed");
  }

  await waitForJob(
    job,
    projectId,
    accessToken,
    opts.pollTimeoutMs ?? 60000,
    opts.pollIntervalMs ?? 1000,
  );
}

// Throws if the job reports an errorResult; returns once state is DONE. Transient poll errors
// are tolerated until the deadline.
async function waitForJob(
  submitted: BqJob,
  projectId: string,
  accessToken: string,
  timeoutMs: number,
  intervalMs: number,
): Promise<void> {
  const jobId = submitted.jobReference?.jobId;
  if (!jobId) throw new Error("BigQuery load job returned no jobId");
  const location = submitted.jobReference?.location;

  const isDone = (j: BqJob): boolean => {
    const err = j.status?.errorResult;
    if (err) {
      const detail = (j.status?.errors ?? [])
        .map((e) => e.message)
        .filter(Boolean)
        .join(" | ");
      throw new Error(
        `BigQuery load job failed: ${err.message ?? err.reason ?? "unknown error"}${
          detail ? ` || errors: ${detail}` : ""
        }`,
      );
    }
    return j.status?.state === "DONE";
  };

  if (isDone(submitted)) return;

  const locationParam = location
    ? `?location=${encodeURIComponent(location)}`
    : "";
  const jobUrl = `https://bigquery.googleapis.com/bigquery/v2/projects/${projectId}/jobs/${jobId}${locationParam}`;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    await sleep(intervalMs);
    const res = await fetch(jobUrl, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) continue; // transient; keep polling until the deadline
    if (isDone((await res.json()) as BqJob)) return;
  }
  throw new Error("BigQuery load job did not complete before timeout");
}

export interface RunQueryOptions {
  projectId: string;
  query: string;
  accessToken: string;
  /** Server-side query timeout. Default 60000 ms. */
  timeoutMs?: number;
}

export type QueryValue = string | number | boolean | null;
export type QueryRow = Record<string, QueryValue>;

interface QueryResponse {
  jobComplete?: boolean;
  schema?: { fields?: Array<{ name: string; type: string }> };
  rows?: Array<{ f: Array<{ v: unknown }> }>;
  errors?: InsertError[];
}

function coerce(value: unknown, type: string): QueryValue {
  if (value === null || value === undefined) return null;
  const s = String(value);
  switch (type) {
    case "INTEGER":
    case "INT64":
    case "FLOAT":
    case "FLOAT64":
    case "NUMERIC":
    case "BIGNUMERIC":
      return Number(s);
    case "BOOLEAN":
    case "BOOL":
      return s === "true";
    default:
      return s;
  }
}

// Runs a standard-SQL query (DDL or SELECT) via jobs.query and returns coerced rows. DDL
// (CREATE OR REPLACE …) returns an empty array. Retries the submit on 5xx/429.
export async function runQuery(opts: RunQueryOptions): Promise<QueryRow[]> {
  const { projectId, query, accessToken } = opts;
  const url = `https://bigquery.googleapis.com/bigquery/v2/projects/${projectId}/queries`;
  const payload = JSON.stringify({
    query,
    useLegacySql: false,
    timeoutMs: opts.timeoutMs ?? 60000,
  });

  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: payload,
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`BigQuery query HTTP ${res.status}`);
        if (attempt < MAX_ATTEMPTS) {
          await sleep(2 ** (attempt - 1) * 250);
          continue;
        }
        throw lastError;
      }
      if (!res.ok) {
        throw new Error(`BigQuery query failed (${res.status}): ${await res.text()}`);
      }
      const json = (await res.json()) as QueryResponse;
      if (json.errors && json.errors.length > 0) {
        throw new Error(`BigQuery query error: ${JSON.stringify(json.errors[0])}`);
      }
      if (json.jobComplete === false) {
        throw new Error("BigQuery query did not complete within timeout");
      }
      const fields = json.schema?.fields ?? [];
      return (json.rows ?? []).map((r) => {
        const row: QueryRow = {};
        r.f.forEach((cell, i) => {
          const field = fields[i];
          if (field) row[field.name] = coerce(cell.v, field.type);
        });
        return row;
      });
    } catch (err) {
      lastError = err;
      const retryable =
        err instanceof Error && /HTTP 5|HTTP 429|fetch|network/i.test(err.message);
      if (attempt < MAX_ATTEMPTS && retryable) {
        await sleep(2 ** (attempt - 1) * 250);
        continue;
      }
      throw lastError;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("BigQuery query failed");
}
