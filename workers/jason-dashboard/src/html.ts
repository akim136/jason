// Renders the Jason dashboard: Cost · Quality · Incidents sections, each from its own KV-cached
// mart slice (injected as window.COST/QUALITY/INCIDENTS and aggregated client-side via Chart.js).
// Client script kept free of ${ } / backticks so the outer template literal doesn't interpolate.

export interface Slice {
  generatedAt: string | null;
  rows: Array<Record<string, number | string | null>>;
}
export interface DashboardData {
  cost: Slice;
  quality: Slice;
  incidents: Slice;
}

const CLIENT_SCRIPT = String.raw`
const num = (v) => (typeof v === 'number' ? v : Number(v) || 0);
const fmtUsd = (n) => '$' + (n || 0).toLocaleString('en-US', { minimumFractionDigits: n < 1 ? 4 : 2, maximumFractionDigits: n < 1 ? 4 : 2 });
const pct = (n) => (100 * (n || 0)).toFixed(1) + '%';
const PALETTE = ['#7c9cff', '#36d399', '#fbbd23', '#f87272', '#a78bfa', '#22d3ee', '#fb923c'];
const grid = 'rgba(255,255,255,0.06)';
if (window.Chart) { Chart.defaults.color = '#9aa4b2'; Chart.defaults.font.family = 'ui-sans-serif, system-ui, sans-serif'; }
const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
function sumByKey(rows, keyFn, valFn) { const m = new Map(); for (const r of rows) { const k = keyFn(r); m.set(k, (m.get(k) || 0) + valFn(r)); } return m; }
function wRate(rows, keyFn, rateKey) { // run_count-weighted rate per key
  const num_ = new Map(), den = new Map();
  for (const r of rows) { const k = keyFn(r), c = num(r.run_count); num_.set(k, (num_.get(k) || 0) + num(r[rateKey]) * c); den.set(k, (den.get(k) || 0) + c); }
  const out = new Map(); for (const k of num_.keys()) out.set(k, den.get(k) ? num_.get(k) / den.get(k) : 0); return out;
}
function mk(id, cfg) { const el = document.getElementById(id); if (el && window.Chart) new Chart(el, cfg); }
const lineY = (fmt) => ({ responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { x: { grid: { color: grid } }, y: { grid: { color: grid }, ticks: { callback: fmt } } } });

// ---- COST ----
(function () {
  const rows = (window.COST && window.COST.rows) || []; if (!rows.length) return;
  const totalCost = rows.reduce((a, r) => a + num(r.cost_usd), 0);
  const totalCalls = rows.reduce((a, r) => a + num(r.call_count), 0);
  const totalErr = rows.reduce((a, r) => a + num(r.error_count), 0);
  const wLat = totalCalls ? rows.reduce((a, r) => a + num(r.avg_latency_ms) * num(r.call_count), 0) / totalCalls : 0;
  set('k-cost', fmtUsd(totalCost)); set('k-calls', totalCalls.toLocaleString());
  set('k-latency', Math.round(wLat).toLocaleString() + ' ms'); set('k-err', pct(totalCalls ? totalErr / totalCalls : 0));
  const dates = [...new Set(rows.map((r) => r.call_date))].sort();
  const agents = [...new Set(rows.map((r) => r.agent))];
  const da = sumByKey(rows, (r) => r.call_date + '|' + r.agent, (r) => num(r.cost_usd));
  mk('c-daily', { type: 'bar', data: { labels: dates, datasets: agents.map((a, i) => ({ label: a, backgroundColor: PALETTE[i % PALETTE.length], data: dates.map((d) => da.get(d + '|' + a) || 0) })) }, options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true, grid: { color: grid } }, y: { stacked: true, grid: { color: grid }, ticks: { callback: (v) => '$' + v } } }, plugins: { legend: { position: 'bottom' } } } });
  const fam = sumByKey(rows, (r) => r.model_family, (r) => num(r.cost_usd));
  mk('c-family', { type: 'doughnut', data: { labels: [...fam.keys()], datasets: [{ data: [...fam.values()], backgroundColor: PALETTE }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } });
  const p95 = new Map(); for (const r of rows) { const k = r.model_family; p95.set(k, Math.max(p95.get(k) || 0, num(r.p95_latency_ms))); }
  mk('c-latency', { type: 'bar', data: { labels: [...p95.keys()], datasets: [{ label: 'p95 ms', data: [...p95.values()], backgroundColor: '#36d399' }] }, options: lineY((v) => v + ' ms') });
  const surf = [...sumByKey(rows, (r) => r.surface, (r) => num(r.cost_usd)).entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  mk('c-surface', { type: 'bar', data: { labels: surf.map((e) => e[0]), datasets: [{ label: 'cost', data: surf.map((e) => e[1]), backgroundColor: '#7c9cff' }] }, options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { color: grid }, ticks: { callback: (v) => '$' + v } }, y: { grid: { color: grid } } } } });
})();

// ---- QUALITY ----
(function () {
  const rows = (window.QUALITY && window.QUALITY.rows) || []; if (!rows.length) return;
  const totalRuns = rows.reduce((a, r) => a + num(r.run_count), 0);
  const w = (key) => totalRuns ? rows.reduce((a, r) => a + num(r[key]) * num(r.run_count), 0) / totalRuns : 0;
  set('q-quality', w('avg_quality').toFixed(3)); set('q-escal', pct(w('escalation_rate')));
  set('q-runs', totalRuns.toLocaleString()); set('q-surfaces', new Set(rows.map((r) => r.surface)).size.toLocaleString());
  const dates = [...new Set(rows.map((r) => r.run_date))].sort();
  const qual = wRate(rows, (r) => r.run_date, 'avg_quality');
  const esc = wRate(rows, (r) => r.run_date, 'escalation_rate');
  mk('q-daily', { type: 'line', data: { labels: dates, datasets: [
    { label: 'avg quality', yAxisID: 'y', borderColor: '#36d399', data: dates.map((d) => qual.get(d) || 0) },
    { label: 'escalation %', yAxisID: 'y1', borderColor: '#f87272', data: dates.map((d) => 100 * (esc.get(d) || 0)) } ] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { x: { grid: { color: grid } }, y: { position: 'left', grid: { color: grid }, suggestedMin: 0, suggestedMax: 1 }, y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { callback: (v) => v + '%' } } } } });
  const qs = wRate(rows, (r) => r.surface, 'avg_quality');
  mk('q-quality-surface', { type: 'bar', data: { labels: [...qs.keys()], datasets: [{ label: 'avg quality', data: [...qs.values()], backgroundColor: '#a78bfa' }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { color: grid } }, y: { grid: { color: grid }, suggestedMax: 1 } } } });
  // quality-by-model table
  const models = [...new Set(rows.map((r) => r.model))];
  const tbody = document.getElementById('q-model-body');
  if (tbody) for (const m of models) {
    const mr = rows.filter((r) => r.model === m); const runs = mr.reduce((a, r) => a + num(r.run_count), 0);
    const wm = (k) => runs ? mr.reduce((a, r) => a + num(r[k]) * num(r.run_count), 0) / runs : 0;
    const tr = document.createElement('tr');
    tr.innerHTML = '<td>' + m + '</td><td>' + runs + '</td><td>' + wm('avg_quality').toFixed(3) + '</td><td>' + pct(wm('escalation_rate')) + '</td>';
    tbody.appendChild(tr);
  }
})();

// ---- INCIDENTS ----
(function () {
  const rows = (window.INCIDENTS && window.INCIDENTS.rows) || []; if (!rows.length) return;
  const sum = (k) => rows.reduce((a, r) => a + num(r[k]), 0);
  const totalRuns = sum('total_runs');
  set('i-runs', totalRuns.toLocaleString()); set('i-esc', sum('escalations').toLocaleString());
  set('i-low', sum('low_quality').toLocaleString());
  set('i-rate', pct(totalRuns ? sum('escalations') / totalRuns : 0));
  const dates = [...rows].map((r) => r.run_date).sort();
  const by = (k) => dates.map((d) => { const r = rows.find((x) => x.run_date === d); return r ? num(r[k]) : 0; });
  mk('i-daily', { type: 'bar', data: { labels: dates, datasets: [
    { label: 'escalations', backgroundColor: '#fbbd23', data: by('escalations') },
    { label: 'low quality', backgroundColor: '#a78bfa', data: by('low_quality') } ] }, options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true, grid: { color: grid } }, y: { stacked: true, grid: { color: grid } } }, plugins: { legend: { position: 'bottom' } } } });
  mk('i-trend', { type: 'line', data: { labels: dates, datasets: [
    { label: 'escalation rate', borderColor: '#fbbd23', data: dates.map((d) => { const r = rows.find((x) => x.run_date === d); return r ? 100 * num(r.escalation_rate) : 0; }) } ] }, options: lineY((v) => v + '%') });
})();
`;

function section(
  id: string,
  title: string,
  slice: Slice,
  bodyHtml: string,
): string {
  const empty = slice.rows.length === 0;
  return `<section id="${id}"><h2 class="sec">${title}</h2>${
    empty
      ? `<div class="card empty">No ${title.toLowerCase()} data cached yet — run a sync, then refresh.</div>`
      : bodyHtml
  }</section>`;
}

export function renderHtml(data: DashboardData): string {
  const inject = (s: Slice) => JSON.stringify(s).replace(/</g, "\\u003c");
  const gen = data.cost.generatedAt ?? data.quality.generatedAt ?? data.incidents.generatedAt;
  const generated = gen ? new Date(gen).toUTCString() : "no data yet";
  const anyData =
    data.cost.rows.length || data.quality.rows.length || data.incidents.rows.length;

  const costBody = `
    <div class="kpis">
      <div class="card kpi"><div class="label">Total spend</div><div class="value" id="k-cost">–</div></div>
      <div class="card kpi"><div class="label">LLM calls</div><div class="value" id="k-calls">–</div></div>
      <div class="card kpi"><div class="label">Avg latency</div><div class="value" id="k-latency">–</div></div>
      <div class="card kpi"><div class="label">Error rate</div><div class="value" id="k-err">–</div></div>
    </div>
    <div class="grid">
      <div class="card full"><h3>Daily spend by agent</h3><div class="chart-box"><canvas id="c-daily"></canvas></div></div>
      <div class="card"><h3>Spend by model family</h3><div class="chart-box"><canvas id="c-family"></canvas></div></div>
      <div class="card"><h3>p95 latency by model family</h3><div class="chart-box"><canvas id="c-latency"></canvas></div></div>
      <div class="card full"><h3>Spend by surface (top 10)</h3><div class="chart-box"><canvas id="c-surface"></canvas></div></div>
    </div>`;

  const qualityBody = `
    <div class="kpis">
      <div class="card kpi"><div class="label">Avg quality</div><div class="value" id="q-quality">–</div></div>
      <div class="card kpi"><div class="label">Escalation rate</div><div class="value" id="q-escal">–</div></div>
      <div class="card kpi"><div class="label">Runs</div><div class="value" id="q-runs">–</div></div>
      <div class="card kpi"><div class="label">Surfaces</div><div class="value" id="q-surfaces">–</div></div>
    </div>
    <div class="grid">
      <div class="card full"><h3>Avg quality · escalation by day</h3><div class="chart-box"><canvas id="q-daily"></canvas></div></div>
      <div class="card"><h3>Avg quality by surface</h3><div class="chart-box"><canvas id="q-quality-surface"></canvas></div></div>
      <div class="card"><h3>Quality by model</h3><table class="tbl"><thead><tr><th>model</th><th>runs</th><th>avg quality</th><th>escalation</th></tr></thead><tbody id="q-model-body"></tbody></table></div>
    </div>`;

  const incidentsBody = `
    <div class="kpis">
      <div class="card kpi"><div class="label">Total runs</div><div class="value" id="i-runs">–</div></div>
      <div class="card kpi"><div class="label">Escalations</div><div class="value" id="i-esc">–</div></div>
      <div class="card kpi"><div class="label">Low quality</div><div class="value" id="i-low">–</div></div>
      <div class="card kpi"><div class="label">Escalation rate</div><div class="value" id="i-rate">–</div></div>
    </div>
    <div class="grid">
      <div class="card full"><h3>Daily escalations · low-quality runs</h3><div class="chart-box"><canvas id="i-daily"></canvas></div></div>
      <div class="card full"><h3>Escalation rate trend</h3><div class="chart-box"><canvas id="i-trend"></canvas></div></div>
    </div>`;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jason · LLM Observability</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b0e14; color: #e6e9ef; font-family: ui-sans-serif, system-ui, sans-serif; }
  header { padding: 22px 28px; border-bottom: 1px solid rgba(255,255,255,0.08); position: sticky; top: 0; background: #0b0e14; z-index: 10; }
  header h1 { margin: 0 0 8px; font-size: 19px; letter-spacing: 0.5px; }
  header .sub { color: #6b7280; font-size: 13px; }
  nav { margin-top: 12px; display: flex; gap: 18px; }
  nav a { color: #9aa4b2; text-decoration: none; font-size: 13px; font-weight: 600; }
  nav a:hover { color: #e6e9ef; }
  .wrap { padding: 24px 28px; max-width: 1200px; margin: 0 auto; }
  section { scroll-margin-top: 110px; margin-bottom: 36px; }
  h2.sec { font-size: 15px; color: #c3c9d4; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 8px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; margin-bottom: 18px; }
  .card { background: #11151f; border: 1px solid rgba(255,255,255,0.07); border-radius: 12px; padding: 16px; }
  .kpi .label { color: #6b7280; font-size: 12px; text-transform: uppercase; letter-spacing: 0.6px; }
  .kpi .value { font-size: 26px; font-weight: 600; margin-top: 6px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .grid .full { grid-column: 1 / -1; }
  .card h3 { margin: 0 0 12px; font-size: 13px; font-weight: 600; color: #c3c9d4; }
  .chart-box { position: relative; height: 280px; }
  .empty { color: #6b7280; padding: 32px; text-align: center; }
  table.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
  table.tbl th { text-align: left; color: #6b7280; font-weight: 600; padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,0.08); }
  table.tbl td { padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,0.04); }
  @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
</style></head>
<body>
<header>
  <h1>🛰️ Jason · LLM Observability</h1>
  <span class="sub">generated ${generated}</span>
  <nav><a href="#cost">Cost</a><a href="#quality">Quality</a><a href="#incidents">Incidents</a></nav>
</header>
<div class="wrap">
  ${
    anyData
      ? section("cost", "Cost Economics", data.cost, costBody) +
        section("quality", "Quality", data.quality, qualityBody) +
        section("incidents", "Incidents", data.incidents, incidentsBody)
      : `<div class="card empty">No mart data cached yet. Trigger a sync (POST /sync on jason-sync), then refresh.</div>`
  }
</div>
<script>
window.COST = ${inject(data.cost)};
window.QUALITY = ${inject(data.quality)};
window.INCIDENTS = ${inject(data.incidents)};
</script>
${anyData ? `<script>${CLIENT_SCRIPT}</script>` : ""}
</body></html>`;
}
