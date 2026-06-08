// JasonClient: the public entry point every agent uses to send telemetry to Jason.
// log() strips prompt/completion text and hashes customer ids before anything is buffered,
// so jason_raw never receives content or raw identifiers.

import type { AgentName, LLMCallEvent } from "@jason/types";
import { EventBuffer } from "./buffer.js";
import { getAccessToken } from "./gcp-auth.js";
import { insertRows } from "./bigquery.js";
import { hashCustomerId } from "./hash.js";
import { redactPII } from "./redaction.js";

export interface JasonClientConfig {
  agent: AgentName;
  projectId: string;
  /** Service account key JSON string, from CF Workers Secrets. */
  serviceAccountKey: string;
  /** HMAC salt from CF Workers Secrets. */
  hashSalt: string;
  /** Default false; samples are opt-in per call and route to the jason_samples dataset. */
  enableSamples?: boolean;
  /** Default 100 rows. */
  bufferSize?: number;
  /** Default 5000 ms. */
  bufferTimeoutMs?: number;
  /** Optional sink for background errors from the fire-and-forget log() path. */
  onError?: (err: unknown) => void;
}

const RAW_DATASET = "jason_raw";
const LLM_CALLS_TABLE = "llm_calls";
const SAMPLES_DATASET = "jason_samples";
const SAMPLES_TABLE = "llm_call_samples";

export class JasonClient {
  private readonly config: JasonClientConfig;
  private readonly buffer: EventBuffer;
  private readonly pending = new Set<Promise<void>>();
  private readonly onError: (err: unknown) => void;

  constructor(config: JasonClientConfig) {
    this.config = config;
    this.onError =
      config.onError ?? ((err) => console.error("[jason-client]", err));
    this.buffer = new EventBuffer({
      bufferSize: config.bufferSize ?? 100,
      bufferTimeoutMs: config.bufferTimeoutMs ?? 5000,
      onFlush: (rows) => this.insert(RAW_DATASET, LLM_CALLS_TABLE, rows),
    });
  }

  // Fire-and-forget. Builds the safe row (async hashing) then buffers it. Errors are routed
  // to onError rather than thrown, so logging never breaks the calling agent.
  log(event: LLMCallEvent): void {
    const work = this.buildRow(event)
      .then((row) => {
        this.buffer.add(row);
      })
      .catch((err) => {
        this.onError(err);
      });
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work));
  }

  // Opt-in sample logging. Routes redacted content to jason_samples. Caller must explicitly
  // pass redact: true; default throws. Requires enableSamples.
  async logSample(
    event: LLMCallEvent,
    opts: { redact: boolean },
  ): Promise<void> {
    if (!opts.redact) {
      throw new Error("Samples must be explicitly redacted before logging");
    }
    if (!this.config.enableSamples) {
      throw new Error("Sampling is disabled; set enableSamples to use logSample");
    }
    const prompt = redactPII(event.prompt_text ?? "");
    const completion = redactPII(event.completion_text ?? "");
    const row: Record<string, unknown> = {
      call_id: event.call_id,
      agent: event.agent,
      surface: event.surface,
      model: event.model,
      prompt_text_redacted: prompt.redacted,
      completion_text_redacted: completion.redacted,
      pii_categories_detected: [
        ...new Set([...prompt.detectedCategories, ...completion.detectedCategories]),
      ],
      created_at: event.created_at,
      sampled_at: new Date().toISOString(),
    };
    await this.insert(SAMPLES_DATASET, SAMPLES_TABLE, [row]);
  }

  /** Force flush of buffered events. Call before worker exit. */
  async flush(): Promise<void> {
    await Promise.allSettled([...this.pending]);
    await this.buffer.flush();
  }

  /** Hash a customer identifier deterministically. Useful for downstream joins. */
  async hashCustomerId(rawId: string): Promise<string> {
    return hashCustomerId(rawId, this.config.hashSalt);
  }

  // Maps an event to a content-free, hashed row for jason_raw.llm_calls. The prompt_text and
  // completion_text fields are never copied; customer_id becomes customer_id_hash.
  private async buildRow(
    event: LLMCallEvent,
  ): Promise<Record<string, unknown>> {
    const row: Record<string, unknown> = {
      call_id: event.call_id,
      agent: event.agent,
      surface: event.surface,
      model: event.model,
      prompt_tokens: event.prompt_tokens,
      completion_tokens: event.completion_tokens,
      cache_creation_tokens: event.cache_creation_tokens,
      cache_read_tokens: event.cache_read_tokens,
      cost_usd: event.cost_usd,
      latency_ms: event.latency_ms,
      status: event.status,
      error_class: event.error_class,
      request_id: event.request_id,
      trace_id: event.trace_id,
      created_at: event.created_at,
    };
    if (event.customer_id) {
      row.customer_id_hash = await this.hashCustomerId(event.customer_id);
    }
    return row;
  }

  private async insert(
    dataset: string,
    table: string,
    rows: Record<string, unknown>[],
  ): Promise<void> {
    if (rows.length === 0) return;
    const accessToken = await getAccessToken(this.config.serviceAccountKey);
    const result = await insertRows({
      projectId: this.config.projectId,
      datasetId: dataset,
      tableId: table,
      rows: rows.map((json) => ({
        insertId: String(json.call_id ?? crypto.randomUUID()),
        json,
      })),
      accessToken,
    });
    if (result.insertErrors && result.insertErrors.length > 0) {
      throw new Error(
        `BigQuery rejected ${result.insertErrors.length} row(s): ${JSON.stringify(
          result.insertErrors[0],
        )}`,
      );
    }
  }
}
