// Agent identifiers for the fleet jason observes. This is a template, so AgentName is open
// (any string). Replace the example below with your real agents.

export type AgentName = string;

export const EXAMPLE_AGENT = "example-agent";

/** All agent names, for iteration / registry building. Extend with your fleet. */
export const AGENT_NAMES: readonly AgentName[] = [EXAMPLE_AGENT] as const;

/** Where an agent runs. Drives how jason-sync reaches its source data. */
export type AgentPlatform = "cloudflare" | "fly";

/** Static metadata about an agent, used by jason-sync to locate its source database. */
export interface AgentMeta {
  name: AgentName;
  /** Cloudflare D1 database name (production). */
  d1Database: string;
  platform: AgentPlatform;
}

/** Registry of agent metadata. Add one entry per agent you onboard. */
export const AGENTS: Record<string, AgentMeta> = {
  [EXAMPLE_AGENT]: {
    name: EXAMPLE_AGENT,
    d1Database: "example-agent-prod",
    platform: "cloudflare",
  },
};
