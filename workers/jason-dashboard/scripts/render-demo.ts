// Renders the dashboard to a static dist/demo.html using synthetic mart slices — no BigQuery,
// no Cloudflare, no tokens. Run with `pnpm demo` from the repo root, then open dist/demo.html.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderHtml, type DashboardData } from "../src/html.js";
import { cost, quality, incidents } from "../../../scripts/synthetic.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const outDir = resolve(repoRoot, "dist");
const outFile = resolve(outDir, "demo.html");

const data: DashboardData = { cost, quality, incidents };

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, renderHtml(data), "utf8");

console.log(
  `wrote ${outFile} — cost ${cost.rows.length}, quality ${quality.rows.length}, incidents ${incidents.rows.length} rows`,
);
