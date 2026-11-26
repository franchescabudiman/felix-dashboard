import { makeSource } from "./source";
import { fetchLog } from "./log";
import type { Subagent } from "./types";

export interface SubagentsSource {
  /** Running and waiting agents first, then the latest finished ones. */
  list(): Promise<Subagent[]>;
}

const minAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

const mock: SubagentsSource = {
  async list() {
    return [
      { id: "s1", name: "researcher", task: "Comparing AI chip roadmaps", status: "running", startedAt: minAgo(4) },
      { id: "s2", name: "builder", task: "Fixing booking form validation", status: "running", startedAt: minAgo(12) },
      { id: "s3", name: "writer", task: "Waiting on you: 2 replies", status: "waiting", startedAt: minAgo(31) },
      { id: "s4", name: "ops", task: "Logged YUMA hours", status: "done", startedAt: minAgo(40), endedAt: minAgo(28) },
    ];
  },
};

// Derived from the Claude Code hook event log (.dashboard/events.jsonl).
const real: SubagentsSource = {
  async list() {
    return (await fetchLog()).subagents;
  },
};

const cloud: SubagentsSource = {
  async list() {
    return (await fetchLog("/api/cloud")).subagents;
  },
};

export const subagents = makeSource<SubagentsSource>("subagents", { mock, real, cloud });
