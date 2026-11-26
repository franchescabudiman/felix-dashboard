/** Tiny change feed so panels refetch when mock (or later, real) data changes. */
export type Topic =
  | "approvals" | "tasks" | "subagents" | "schedules" | "activity"
  | "calendar" | "knowledge" | "usage" | "stats" | "conversations";

const versions = new Map<Topic, number>();
const listeners = new Set<() => void>();

export const emit = (topic: Topic) => {
  versions.set(topic, (versions.get(topic) ?? 0) + 1);
  listeners.forEach((l) => l());
};
export const version = (topic: Topic) => versions.get(topic) ?? 0;
export const subscribeBus = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
