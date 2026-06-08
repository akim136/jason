// jason-sync cron entrypoint. Each run, for every registered syncer table: read the KV
// watermark, pull new D1 rows, transform them (drop content, hash ids), insert to BigQuery,
// then advance the watermark only on success. Per-table failures alert Slack and do not
// advance the watermark, so the next run retries from the last good point.

import { hashCustomerId } from "@jason/client";
import type { Env } from "./env.js";
import { BigQueryClient } from "./bigquery-client.js";
import { getWatermark, setWatermark } from "./watermark.js";
import { postSlackAlert } from "./slack.js";
import { runTransforms } from "./transform.js";
import { exampleAgentSyncer } from "./syncers/example-agent.js";
import type {
  SyncerInterface,
  SyncTable,
  TransformContext,
} from "./syncers/_interface.js";

// Register one syncer per agent.
const SYNCERS: SyncerInterface[] = [exampleAgentSyncer];
const D1_BATCH_LIMIT = 5000;

export default {
  async scheduled(
    _event: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    // Await directly rather than waitUntil: this is the unit of work for the cron, so the
    // invocation should stay alive until every table has synced. The account is at the
    // 5-cron free-plan limit, so the nightly run is driven by GitHub Actions hitting the
    // fetch trigger below; this handler stays for if a cron slot ever frees up.
    await runAllSyncers(env);
    await runTransforms(env);
  },

  // Authenticated HTTP trigger. POST /sync with `Authorization: Bearer <SYNC_TRIGGER_TOKEN>`
  // runs the sync. Used by the nightly GitHub Actions workflow (and for manual runs).
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/sync") {
      return new Response("not found", { status: 404 });
    }
    const provided = request.headers.get("authorization") ?? "";
    if (!env.SYNC_TRIGGER_TOKEN || provided !== `Bearer ${env.SYNC_TRIGGER_TOKEN}`) {
      return new Response("unauthorized", { status: 401 });
    }
    await runAllSyncers(env);
    await runTransforms(env);
    return Response.json({ ok: true });
  },
} satisfies ExportedHandler<Env>;

export async function runAllSyncers(env: Env): Promise<void> {
  const bq = new BigQueryClient(env);
  const ctx: TransformContext = {
    hashId: (rawId) => hashCustomerId(rawId, env.JASON_HASH_SALT),
  };

  for (const syncer of SYNCERS) {
    for (const table of syncer.tables) {
      try {
        await syncTable(env, bq, syncer, table, ctx);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Log so failures are visible in `wrangler tail` even when no Slack webhook is set.
        console.error(
          `jason-sync: ${syncer.agentName}.${table.d1Table} failed: ${message}`,
        );
        await postSlackAlert(
          env.SLACK_WEBHOOK_URL,
          `jason-sync: ${syncer.agentName}.${table.d1Table} failed: ${message}`,
        );
      }
    }
  }
}

async function syncTable(
  env: Env,
  bq: BigQueryClient,
  syncer: SyncerInterface,
  table: SyncTable,
  ctx: TransformContext,
): Promise<void> {
  const since = await getWatermark(env.JASON_KV, syncer.agentName, table.d1Table);
  console.log(`jason-sync: ${syncer.agentName}.${table.d1Table} watermark=${since}`);
  const bound: number | string =
    table.watermarkType === "number" ? Number(since) : since;

  const db = env[table.d1Binding] as unknown as D1Database;
  const sql = `${table.selectQuery()} LIMIT ${D1_BATCH_LIMIT}`;
  const { results } = await db
    .prepare(sql)
    .bind(bound)
    .all<Record<string, unknown>>();

  if (!results || results.length === 0) {
    console.log(`jason-sync: ${syncer.agentName}.${table.d1Table} no new rows`);
    return;
  }

  const rows: Record<string, unknown>[] = [];
  let maxWatermark = since;
  for (const row of results) {
    rows.push(await table.transformRow(row, ctx));
    maxWatermark = advanceWatermark(
      maxWatermark,
      String(row[table.watermarkField]),
      table.watermarkType,
    );
  }

  // Load first; only advance the watermark if the load job succeeded. Load jobs are atomic,
  // so the whole batch lands or none does. Dedup relies on the watermark advancing only after
  // a confirmed load; a crash between load-success and watermark-write could re-load one batch.
  await bq.insert(table.bqTable, rows);
  await setWatermark(env.JASON_KV, syncer.agentName, table.d1Table, maxWatermark);
  console.log(
    `jason-sync: ${syncer.agentName}.${table.d1Table} -> ${table.bqTable}: loaded ${rows.length} rows (watermark ${maxWatermark})`,
  );
}

// Returns the larger of two watermark values, compared numerically when the column is numeric
// and lexically otherwise (ISO 8601 strings sort correctly lexically).
function advanceWatermark(
  current: string,
  candidate: string,
  type: "number" | "string",
): string {
  if (type === "number") {
    return Number(candidate) > Number(current) ? candidate : current;
  }
  return candidate > current ? candidate : current;
}
