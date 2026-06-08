// Tests for HMAC-SHA-256 customer id hashing: determinism, salt sensitivity, shape.

import { describe, it, expect } from "vitest";
import { hashCustomerId } from "../src/hash.js";

describe("hashCustomerId", () => {
  it("is deterministic for the same id and salt", async () => {
    const a = await hashCustomerId("user-42", "salt-one");
    const b = await hashCustomerId("user-42", "salt-one");
    expect(a).toBe(b);
  });

  it("produces different hashes for different salts", async () => {
    const a = await hashCustomerId("user-42", "salt-one");
    const b = await hashCustomerId("user-42", "salt-two");
    expect(a).not.toBe(b);
  });

  it("produces different hashes for different ids", async () => {
    const a = await hashCustomerId("user-42", "salt-one");
    const b = await hashCustomerId("user-43", "salt-one");
    expect(a).not.toBe(b);
  });

  it("always returns 16 hex characters", async () => {
    for (const id of ["a", "user-42", "x".repeat(500), "李雷@测试"]) {
      const h = await hashCustomerId(id, "salt-one");
      expect(h).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it("handles unicode ids without throwing", async () => {
    const h = await hashCustomerId("café-☕-Ω", "salt-one");
    expect(h).toMatch(/^[0-9a-f]{16}$/);
  });

  it("handles a realistic 32-byte hex salt", async () => {
    const salt =
      "9f1d2c3b4a5968778695a4b3c2d1e0f00f1e2d3c4b5a69788796a5b4c3d2e1f0";
    const a = await hashCustomerId("LP-9001", salt);
    const b = await hashCustomerId("LP-9001", salt);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it("throws on an empty salt", async () => {
    await expect(hashCustomerId("user-42", "")).rejects.toThrow(/salt/);
  });
});
