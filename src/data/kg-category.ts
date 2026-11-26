import type { Category } from "./types";

/** Note type -> filter chip. Unknown types land in Ideas & research. Shared by the server route and the mock. */
const BY_KIND: Record<string, Category> = {
  person: "People", organization: "People",
  project: "Projects & businesses", site: "Projects & businesses", domain: "Projects & businesses", repo: "Projects & businesses",
  service: "Projects & businesses", environment: "Projects & businesses",
  decision: "Memory", log: "Memory", index: "Memory", "working-memory": "Memory", tasks: "Memory", blockers: "Memory", todo: "Memory", "on-hold": "Memory",
  tool: "Files & sources", skill: "Files & sources", agent: "Files & sources", account: "Files & sources", backup: "Files & sources",
  concept: "Ideas & research",
};
export const categoryOf = (kind: string): Category => BY_KIND[kind] ?? "Ideas & research";
