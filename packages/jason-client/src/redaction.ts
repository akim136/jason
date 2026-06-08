// PII redaction. Strips emails, phones, SSNs, credit cards, and account numbers from text.
// Used only by the opt-in logSample path; jason_raw never receives text.

export interface RedactionResult {
  redacted: string;
  /** PII categories detected and stripped, e.g. ["email", "phone"]. */
  detectedCategories: string[];
}

// Luhn check so the credit-card pattern does not redact arbitrary digit runs.
function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48; // '0' is 48
    if (d < 0 || d > 9) return false;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

// Patterns are applied in order. Each replacement inserts a token with no digits or "@",
// so later patterns cannot re-match an already-redacted span. Order matters: email and SSN
// before the broader credit-card and phone patterns, account numbers last.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
// 13-19 digits with optional single spaces or dashes between (never leading or trailing).
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;
// US phone: optional +1/1 country prefix, (NNN) or NNN area code, separators required.
const PHONE =
  /(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}\b/g;
// Bare 11-digit +1 form, e.g. +12025550123.
const PHONE_E164 = /\+1\d{10}\b/g;
// Conservative account-number catch: 12-17 digit runs left after the above.
const ACCOUNT = /\b\d{12,17}\b/g;

export function redactPII(text: string): RedactionResult {
  const detected = new Set<string>();
  let out = text;

  out = out.replace(EMAIL, () => {
    detected.add("email");
    return "[REDACTED:email]";
  });

  out = out.replace(SSN, () => {
    detected.add("ssn");
    return "[REDACTED:ssn]";
  });

  out = out.replace(CARD, (match) => {
    const digits = match.replace(/[ -]/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      detected.add("credit_card");
      return "[REDACTED:credit_card]";
    }
    return match;
  });

  out = out.replace(PHONE_E164, () => {
    detected.add("phone");
    return "[REDACTED:phone]";
  });

  out = out.replace(PHONE, () => {
    detected.add("phone");
    return "[REDACTED:phone]";
  });

  out = out.replace(ACCOUNT, () => {
    detected.add("account");
    return "[REDACTED:account]";
  });

  return { redacted: out, detectedCategories: [...detected] };
}
