// Tests for the free batch load-job path: multipart submit, poll to DONE, errors, retry.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { loadRows } from "../src/bigquery.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const baseOpts = {
  projectId: "proj",
  datasetId: "jason_raw",
  tableId: "example_agent_runs",
  accessToken: "fake-token",
  pollIntervalMs: 1,
  pollTimeoutMs: 1000,
};

describe("loadRows", () => {
  it("submits a multipart load job and resolves once the job is DONE", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          jobReference: { jobId: "job-1", location: "US" },
          status: { state: "RUNNING" },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ status: { state: "DONE" } }));

    await loadRows({
      ...baseOpts,
      rows: [{ run_id: "r1", cost_usd: 0.04 }],
    });

    // First call is the multipart upload.
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("/upload/bigquery/v2/projects/proj/jobs?uploadType=multipart");
    expect(init.headers["content-type"]).toMatch(/^multipart\/related; boundary=/);
    expect(init.body).toContain("NEWLINE_DELIMITED_JSON");
    expect(init.body).toContain("CREATE_NEVER");
    expect(init.body).toContain('"tableId":"example_agent_runs"');
    expect(init.body).toContain('{"run_id":"r1","cost_usd":0.04}');

    // Second call is the job poll.
    expect(fetchMock.mock.calls[1]![0]).toContain(
      "/bigquery/v2/projects/proj/jobs/job-1",
    );
  });

  it("serializes multiple rows as newline-delimited JSON", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        jobReference: { jobId: "job-2" },
        status: { state: "DONE" },
      }),
    );
    await loadRows({ ...baseOpts, rows: [{ a: 1 }, { a: 2 }] });
    const body = fetchMock.mock.calls[0]![1].body as string;
    expect(body).toContain('{"a":1}\n{"a":2}');
    // No poll needed since the submit already reported DONE.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws when the job reports an errorResult", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          jobReference: { jobId: "job-3", location: "US" },
          status: { state: "RUNNING" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          status: { state: "DONE", errorResult: { message: "schema mismatch" } },
        }),
      );
    await expect(
      loadRows({ ...baseOpts, rows: [{ a: 1 }] }),
    ).rejects.toThrow(/schema mismatch/);
  });

  it("retries the submit on a 5xx then succeeds", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "unavailable" }, 503))
      .mockResolvedValueOnce(
        jsonResponse({
          jobReference: { jobId: "job-4" },
          status: { state: "DONE" },
        }),
      );
    await loadRows({ ...baseOpts, rows: [{ a: 1 }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does nothing for an empty batch", async () => {
    await loadRows({ ...baseOpts, rows: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
