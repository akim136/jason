// Post-load transform: builds the staging view + cost mart in BigQuery, then caches the
// dashboard slice to KV so the dashboard worker never has to query BigQuery. Runs after the
// syncers on every sync. Failures are logged + Slacked but never thrown past the handler.

import { getAccessToken, runQuery } from "@jason/client";
import type { Env } from "./env.js";
import { postSlackAlert } from "./slack.js";
import {
  STG_LLM_CALLS,
  MART_COST_ECONOMICS,
  SELECT_DASHBOARD,
} from "./transforms/cost-economics.js";
import {
  MART_QUALITY,
  MART_INCIDENTS,
  SELECT_QUALITY,
  SELECT_INCIDENTS,
} from "./transforms/quality.js";

export const COST_ECONOMICS_KV_KEY = "mart:cost_economics";
export const QUALITY_KV_KEY = "mart:quality";
export const INCIDENTS_KV_KEY = "mart:incidents";

export async function runTransforms(env: Env): Promise<void> {
  try {
    const accessToken = await getAccessToken(env.GCP_SERVICE_ACCOUNT_KEY);
    const projectId = env.GCP_PROJECT_ID;

    const generatedAt = new Date().toISOString();

    // Cost economics.
    await runQuery({ projectId, query: STG_LLM_CALLS, accessToken });
    await runQuery({ projectId, query: MART_COST_ECONOMICS, accessToken });
    const costRows = await runQuery({ projectId, query: SELECT_DASHBOARD, accessToken });
    await env.JASON_KV.put(
      COST_ECONOMICS_KV_KEY,
      JSON.stringify({ generatedAt, rows: costRows }),
    );

    // Quality + daily incident signals, both from example_agent_runs.
    await runQuery({ projectId, query: MART_QUALITY, accessToken });
    await runQuery({ projectId, query: MART_INCIDENTS, accessToken });
    const qualityRows = await runQuery({ projectId, query: SELECT_QUALITY, accessToken });
    const incidentRows = await runQuery({ projectId, query: SELECT_INCIDENTS, accessToken });
    await env.JASON_KV.put(QUALITY_KV_KEY, JSON.stringify({ generatedAt, rows: qualityRows }));
    await env.JASON_KV.put(INCIDENTS_KV_KEY, JSON.stringify({ generatedAt, rows: incidentRows }));

    console.log(
      `jason-sync: transforms cached to KV — cost ${costRows.length}, quality ${qualityRows.length}, incidents ${incidentRows.length} rows`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`jason-sync: transform failed: ${message}`);
    await postSlackAlert(env.SLACK_WEBHOOK_URL, `jason-sync transform failed: ${message}`);
  }
}
