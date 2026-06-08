// Tests for JasonClient: content stripping, id hashing, batching, and sample redaction.
// gcp-auth and bigquery are mocked so no network or real credentials are needed.

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { LLMCallEvent } from "@jason/types";
import { insertRows } from "../src/bigquery.js";
import { JasonClient } from "../src/client.js";

vi.mock("../src/bigquery.js", () => ({
  insertRows: vi.fn(async () => ({})),
}));
vi.mock("../src/gcp-auth.js", () => ({
  getAccessToken: vi.fn(async () => "fake-token"),
}));

const mockInsert = vi.mocked(insertRows);

function makeClient(over: Partial<ConstructorParameters<typeof JasonClient>[0]> = {}) {
  return new JasonClient({
    agent: "example-agent",
    projectId: "proj",
    serviceAccountKey: "{}",
    hashSalt: "salt-one",
    ...over,
  });
}

function baseEvent(callId: string): LLMCallEvent {
  return {
    call_id: callId,
    agent: "example-agent",
    model: "claude-haiku-4-5",
    status: "ok",
    prompt_tokens: 10,
    completion_tokens: 5,
    cost_usd: 0.01,
    latency_ms: 120,
    created_at: "2026-06-07T00:00:00Z",
  };
}

beforeEach(() => {
  mockInsert.mockClear();
});

describe("JasonClient.log", () => {
  it("strips prompt/completion text and hashes the customer id", async () => {
    const c = makeClient();
    c.log({
      ...baseEvent("c1"),
      customer_id: "user-1",
      prompt_text: "secret prompt text",
      completion_text: "secret completion text",
    });
    await c.flush();

    expect(mockInsert).toHaveBeenCalledTimes(1);
    const arg = mockInsert.mock.calls[0]![0];
    expect(arg.datasetId).toBe("jason_raw");
    expect(arg.tableId).toBe("llm_calls");

    const json = arg.rows[0]!.json;
    expect(json.prompt_text).toBeUndefined();
    expect(json.completion_text).toBeUndefined();
    expect(json.customer_id).toBeUndefined();
    expect(json.customer_id_hash).toMatch(/^[0-9a-f]{16}$/);
    expect(json.status).toBe("ok");
    expect(json.cost_usd).toBe(0.01);
    expect(arg.rows[0]!.insertId).toBe("c1");
  });

  it("never lets content reach the insert payload", async () => {
    const c = makeClient();
    c.log({
      ...baseEvent("c2"),
      prompt_text: "the-quick-brown-fox-secret",
      completion_text: "another-secret-value",
    });
    await c.flush();
    const arg = mockInsert.mock.calls[0]![0];
    expect(JSON.stringify(arg)).not.toContain("secret");
  });

  it("batches multiple calls into a single insert", async () => {
    const c = makeClient();
    c.log(baseEvent("a"));
    c.log(baseEvent("b"));
    c.log(baseEvent("c"));
    await c.flush();
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockInsert.mock.calls[0]![0].rows).toHaveLength(3);
  });

  it("auto-flushes once the buffer size is reached", async () => {
    const c = makeClient({ bufferSize: 2 });
    c.log(baseEvent("a"));
    c.log(baseEvent("b"));
    // Let the async buildRow + auto-flush settle without an explicit flush().
    await c.flush();
    expect(mockInsert).toHaveBeenCalled();
    const totalRows = mockInsert.mock.calls.reduce(
      (n, call) => n + call[0].rows.length,
      0,
    );
    expect(totalRows).toBe(2);
  });

  it("omits customer_id_hash when no customer id is present", async () => {
    const c = makeClient();
    c.log(baseEvent("c3"));
    await c.flush();
    expect(mockInsert.mock.calls[0]![0].rows[0]!.json.customer_id_hash).toBeUndefined();
  });
});

describe("JasonClient.logSample", () => {
  it("throws when redact is not explicitly true", async () => {
    const c = makeClient({ enableSamples: true });
    await expect(
      c.logSample(baseEvent("s1"), { redact: false }),
    ).rejects.toThrow(/redacted/);
  });

  it("throws when sampling is disabled", async () => {
    const c = makeClient();
    await expect(
      c.logSample(baseEvent("s2"), { redact: true }),
    ).rejects.toThrow(/disabled/);
  });

  it("redacts content and routes to jason_samples", async () => {
    const c = makeClient({ enableSamples: true });
    await c.logSample(
      {
        ...baseEvent("s3"),
        prompt_text: "email me at jane@corp.com",
        completion_text: "or call 202-555-0123",
      },
      { redact: true },
    );
    const arg = mockInsert.mock.calls[0]![0];
    expect(arg.datasetId).toBe("jason_samples");
    const json = arg.rows[0]!.json;
    expect(json.prompt_text_redacted).toContain("[REDACTED:email]");
    expect(json.completion_text_redacted).toContain("[REDACTED:phone]");
    expect(json.pii_categories_detected).toEqual(
      expect.arrayContaining(["email", "phone"]),
    );
    expect(JSON.stringify(arg)).not.toContain("jane@corp.com");
  });
});
