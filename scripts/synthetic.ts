// Synthetic mart slices for the offline demo. No infrastructure required: these are the exact
// shapes jason-sync caches to KV (cost_economics / quality / incidents), so the dashboard renders
// from them unchanged. Deterministic (seeded PRNG + fixed anchor date) so the screenshot is stable.

export interface Slice {
  generatedAt: string | null;
  rows: Array<Record<string, number | string | null>>;
}

// Deterministic PRNG (mulberry32) — keeps the demo + screenshot reproducible across runs.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r = rng(20260601);
const rand = (lo: number, hi: number) => lo + (hi - lo) * r();
const randint = (lo: number, hi: number) => Math.floor(rand(lo, hi + 1));
const round = (n: number, d = 0) => {
  const p = 10 ** d;
  return Math.round(n * p) / p;
};

const DAYS = 14;
const ANCHOR = "2026-06-07"; // fixed end date so output never drifts

// Build the trailing-N-day date list ending at ANCHOR, as YYYY-MM-DD strings.
function lastDates(n: number): string[] {
  const end = new Date(ANCHOR + "T00:00:00Z");
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(end.getUTCDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

const AGENTS = ["billing-agent", "support-agent", "research-agent"] as const;
const SURFACES = ["api", "chat", "webhook", "batch"] as const;
// model -> family, rough blended $/1k-token, and base latency profile.
const MODELS = [
  { model: "claude-opus-4-8", family: "opus", rate: 0.012, lat: 2600 },
  { model: "claude-sonnet-4-6", family: "sonnet", rate: 0.004, lat: 1400 },
  { model: "claude-haiku-4-5", family: "haiku", rate: 0.0011, lat: 650 },
] as const;

const dates = lastDates(DAYS);

// ---- COST: one row per (day, agent, model_family, surface) ----
const costRows: Slice["rows"] = [];
for (const [di, call_date] of dates.entries()) {
  // a gentle week-over-week ramp so the daily chart trends upward
  const ramp = 1 + di * 0.04;
  for (const agent of AGENTS) {
    for (const m of MODELS) {
      for (const surface of SURFACES) {
        // not every combo is used every day
        if (r() < 0.25) continue;
        const call_count = Math.max(1, Math.round(randint(40, 900) * ramp));
        const promptPer = randint(280, 2200);
        const complPer = randint(60, 700);
        const prompt_tokens = call_count * promptPer;
        const completion_tokens = call_count * complPer;
        const cache_read_tokens = Math.round(prompt_tokens * rand(0.1, 0.6));
        const cost_usd =
          ((prompt_tokens - cache_read_tokens + cache_read_tokens * 0.1) / 1000) * m.rate +
          (completion_tokens / 1000) * m.rate * 4;
        const avg_latency_ms = round(m.lat * rand(0.8, 1.3));
        const error_count = r() < 0.5 ? randint(0, Math.ceil(call_count * 0.02)) : 0;
        costRows.push({
          call_date,
          agent,
          model_family: m.family,
          surface,
          call_count,
          prompt_tokens,
          completion_tokens,
          cache_read_tokens,
          avg_cache_hit_rate: round(cache_read_tokens / prompt_tokens, 4),
          cost_usd: round(cost_usd, 6),
          avg_latency_ms,
          p50_latency_ms: round(avg_latency_ms * 0.9),
          p95_latency_ms: round(avg_latency_ms * rand(1.6, 2.4)),
          error_count,
          error_rate: round(error_count / call_count, 4),
        });
      }
    }
  }
}

// ---- QUALITY: one row per (day, agent, surface, model) ----
const qualityRows: Slice["rows"] = [];
for (const run_date of dates) {
  for (const agent of AGENTS) {
    for (const surface of SURFACES) {
      if (r() < 0.3) continue;
      const m = MODELS[randint(0, MODELS.length - 1)]!;
      const run_count = randint(30, 600);
      // opus scores a touch higher; chat surface escalates a touch more
      const base = m.family === "opus" ? 0.9 : m.family === "sonnet" ? 0.84 : 0.78;
      const avg_quality = Math.min(0.99, round(base + rand(-0.08, 0.06), 3));
      const escBase = surface === "chat" ? 0.12 : 0.06;
      qualityRows.push({
        run_date,
        agent,
        surface,
        model: m.model,
        run_count,
        avg_quality,
        escalation_rate: round(Math.max(0, escBase + rand(-0.04, 0.05)), 3),
      });
    }
  }
}

// ---- INCIDENTS: one row per day, rolled up across all agents ----
const incidentRows: Slice["rows"] = [];
for (const run_date of dates) {
  const dayQ = qualityRows.filter((q) => q.run_date === run_date);
  const total_runs = dayQ.reduce((a, q) => a + Number(q.run_count), 0);
  const escalations = Math.round(
    dayQ.reduce((a, q) => a + Number(q.run_count) * Number(q.escalation_rate), 0),
  );
  const low_quality = Math.round(total_runs * rand(0.02, 0.07));
  incidentRows.push({
    run_date,
    total_runs,
    escalations,
    low_quality,
    escalation_rate: round(total_runs ? escalations / total_runs : 0, 3),
  });
}

const generatedAt = ANCHOR + "T07:00:00.000Z";

export const cost: Slice = { generatedAt, rows: costRows };
export const quality: Slice = { generatedAt, rows: qualityRows };
export const incidents: Slice = { generatedAt, rows: incidentRows };
