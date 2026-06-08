// KV-backed high-watermark tracking, one value per (agent, table).
// Value is the last successfully synced watermark field value, stored as a string.

import type { AgentName } from "@jason/client";

// First run defaults to "0", a universal minimum: it is below every numeric epoch (whatever
// the unit, seconds or milliseconds) and sorts before any ISO 8601 timestamp string, so the
// first sync backfills all existing rows. Subsequent runs resume from the stored watermark.
// (An earlier default of "7 days ago in ms" silently filtered out second-epoch rows.)
const DEFAULT_WATERMARK = "0";

function key(agent: AgentName, table: string): string {
  return `watermark:${agent}:${table}`;
}

export async function getWatermark(
  kv: KVNamespace,
  agent: AgentName,
  table: string,
): Promise<string> {
  return (await kv.get(key(agent, table))) ?? DEFAULT_WATERMARK;
}

export async function setWatermark(
  kv: KVNamespace,
  agent: AgentName,
  table: string,
  value: string,
): Promise<void> {
  await kv.put(key(agent, table), value);
}
