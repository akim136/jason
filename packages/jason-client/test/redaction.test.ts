// Tests for PII redaction across email, phone, SSN, credit card, account, and edge cases.

import { describe, it, expect } from "vitest";
import { redactPII } from "../src/redaction.js";

describe("redactPII email", () => {
  it("redacts a simple email", () => {
    const r = redactPII("Contact john.doe@example.com please");
    expect(r.redacted).toBe("Contact [REDACTED:email] please");
    expect(r.detectedCategories).toContain("email");
  });

  it("redacts plus-addressed and subdomain emails", () => {
    expect(redactPII("a.b+tag@mail.corp.example.co").redacted).toBe(
      "[REDACTED:email]",
    );
  });

  it("redacts multiple emails", () => {
    const r = redactPII("a@x.com and b@y.org");
    expect(r.redacted).toBe("[REDACTED:email] and [REDACTED:email]");
  });
});

describe("redactPII ssn", () => {
  it("redacts a standard SSN", () => {
    const r = redactPII("SSN is 123-45-6789.");
    expect(r.redacted).toBe("SSN is [REDACTED:ssn].");
    expect(r.detectedCategories).toContain("ssn");
  });

  it("does not redact a 9-digit run without dashes as an SSN", () => {
    const r = redactPII("ref 123456789 end");
    expect(r.detectedCategories).not.toContain("ssn");
  });
});

describe("redactPII phone", () => {
  it("redacts (NNN) NNN-NNNN", () => {
    expect(redactPII("call (202) 555-0123 now").redacted).toBe(
      "call [REDACTED:phone] now",
    );
  });

  it("redacts NNN-NNN-NNNN", () => {
    expect(redactPII("202-555-0123").redacted).toBe("[REDACTED:phone]");
  });

  it("redacts NNN.NNN.NNNN", () => {
    expect(redactPII("202.555.0123").redacted).toBe("[REDACTED:phone]");
  });

  it("redacts +1 prefixed numbers", () => {
    expect(redactPII("+1 202 555 0123").redacted).toBe("[REDACTED:phone]");
  });

  it("redacts the bare +1NNNNNNNNNN form", () => {
    expect(redactPII("ring +12025550123 ok").redacted).toBe(
      "ring [REDACTED:phone] ok",
    );
  });
});

describe("redactPII credit card", () => {
  it("redacts a Luhn-valid card with spaces", () => {
    const r = redactPII("card 4111 1111 1111 1111 ok");
    expect(r.redacted).toBe("card [REDACTED:credit_card] ok");
    expect(r.detectedCategories).toContain("credit_card");
  });

  it("redacts a Luhn-valid card without separators", () => {
    expect(redactPII("4111111111111111").redacted).toBe(
      "[REDACTED:credit_card]",
    );
  });

  it("does not flag a Luhn-invalid 16-digit run as a card", () => {
    const r = redactPII("1234567890123456");
    expect(r.detectedCategories).not.toContain("credit_card");
  });
});

describe("redactPII account numbers", () => {
  it("redacts a 12-17 digit account run", () => {
    const r = redactPII("acct 123456789012 end");
    expect(r.redacted).toBe("acct [REDACTED:account] end");
    expect(r.detectedCategories).toContain("account");
  });

  it("a Luhn-invalid 16-digit run falls through to account", () => {
    expect(redactPII("1234567890123456").detectedCategories).toContain(
      "account",
    );
  });
});

describe("redactPII mixed and edge cases", () => {
  it("redacts several categories in one string", () => {
    const r = redactPII("email a@b.com phone 202-555-0123 ssn 123-45-6789");
    expect(r.redacted).toBe(
      "email [REDACTED:email] phone [REDACTED:phone] ssn [REDACTED:ssn]",
    );
    expect(r.detectedCategories).toEqual(
      expect.arrayContaining(["email", "phone", "ssn"]),
    );
  });

  it("returns empty for an empty string", () => {
    const r = redactPII("");
    expect(r.redacted).toBe("");
    expect(r.detectedCategories).toEqual([]);
  });

  it("leaves clean text untouched", () => {
    const r = redactPII("the quick brown fox");
    expect(r.redacted).toBe("the quick brown fox");
    expect(r.detectedCategories).toEqual([]);
  });

  it("preserves surrounding unicode while redacting", () => {
    const r = redactPII("café ☕ john@example.com Ω");
    expect(r.redacted).toBe("café ☕ [REDACTED:email] Ω");
  });

  it("handles a string that is only PII", () => {
    expect(redactPII("john@example.com").redacted).toBe("[REDACTED:email]");
  });

  it("does not leave the original PII anywhere in the output", () => {
    const r = redactPII("reach me at jane@corp.com or 202-555-0123");
    expect(r.redacted).not.toContain("jane@corp.com");
    expect(r.redacted).not.toContain("202-555-0123");
  });
});
