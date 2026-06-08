// jason-dashboard: token-gated worker serving the Jason dashboard from KV. Makes no BigQuery
// calls — it reads the mart slices that jason-sync caches to JASON_KV.

import type { Env } from "./env.js";
import { renderHtml, type DashboardData, type Slice } from "./html.js";

const KEYS = {
  cost: "mart:cost_economics",
  quality: "mart:quality",
  incidents: "mart:incidents",
} as const;

const EMPTY: Slice = { generatedAt: null, rows: [] };

function authorized(request: Request, url: URL, env: Env): boolean {
  if (!env.DASHBOARD_TOKEN) return false;
  const fromQuery = url.searchParams.get("t");
  const fromHeader = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return fromQuery === env.DASHBOARD_TOKEN || fromHeader === env.DASHBOARD_TOKEN;
}

async function readSlice(env: Env, key: string): Promise<Slice> {
  const raw = await env.JASON_KV.get(key);
  return raw ? (JSON.parse(raw) as Slice) : EMPTY;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!authorized(request, url, env)) {
      return new Response("unauthorized", { status: 401 });
    }

    const [cost, quality, incidents] = await Promise.all([
      readSlice(env, KEYS.cost),
      readSlice(env, KEYS.quality),
      readSlice(env, KEYS.incidents),
    ]);
    const data: DashboardData = { cost, quality, incidents };

    // /api/<section> returns the raw cached slice.
    const apiMatch = url.pathname.match(/^\/api\/(cost|quality|incidents)$/);
    if (apiMatch) {
      return Response.json(data[apiMatch[1] as keyof DashboardData]);
    }
    if (url.pathname === "/") {
      return new Response(renderHtml(data), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
