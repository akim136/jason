// Environment bindings for the jason-sync worker. Mirrors wrangler.toml.

export interface Env {
  // D1 databases — one binding per agent. Add more as you onboard agents.
  AGENT_DB: D1Database;

  // KV for high-watermark tracking.
  JASON_KV: KVNamespace;

  // Plain vars.
  GCP_PROJECT_ID: string;
  JASON_ENV: string;

  // Secrets (wrangler secret put).
  GCP_SERVICE_ACCOUNT_KEY: string;
  JASON_HASH_SALT: string;
  SLACK_WEBHOOK_URL: string;
  /** Bearer token required by the POST /sync HTTP trigger (GitHub Actions). */
  SYNC_TRIGGER_TOKEN: string;
}
