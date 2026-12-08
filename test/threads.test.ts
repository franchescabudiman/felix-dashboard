import assert from "node:assert/strict";
import { test } from "node:test";
import type { Conversation } from "../src/data/types.ts";
import { groupByLane, isUnread, lanesIn, markSeen, mergeThreads, preview, stateOf } from "../src/lib/threads.ts";

const t = (id: string, updated: string, extra: Partial<Conversation> = {}): Conversation => ({
  id, title: id, updated, messages: [{ role: "user", text: "q" }, { role: "felix", text: "a" }], ...extra,
});

test("threads: a live copy replaces its saved one, newest first", () => {
  const past = [t("a", "2026-12-08T09:00:00Z"), t("b", "2026-12-08T10:00:00Z")];
  const live = [t("a", "2026-12-08T11:00:00Z", { title: "live a" })];
  const all = mergeThreads(past, live);
  assert.deepEqual(all.map((c) => [c.id, c.title]), [["a", "live a"], ["b", "b"]]);
});

test("threads: grouped by lane, busiest lane first; a missing lane is Felix; a filter narrows and falls back to all", () => {
  const all = [
    t("f1", "2026-12-08T08:00:00Z"),
    t("s1", "2026-12-08T09:00:00Z", { lane: "swify" }),
    t("f2", "2026-12-08T10:00:00Z", { lane: "felix" }),
    t("r1", "2026-12-07T10:00:00Z", { lane: "routine" }),
  ];
  assert.deepEqual(lanesIn(all), ["felix", "swify", "routine"]);
  assert.deepEqual(groupByLane(all, "all").map((g) => [g.lane, g.threads.map((c) => c.id)]), [["felix", ["f2", "f1"]], ["swify", ["s1"]], ["routine", ["r1"]]]);
  assert.deepEqual(groupByLane(all, "swify").map((g) => g.lane), ["swify"]);
  assert.deepEqual(groupByLane(all, "local").map((g) => g.lane), ["felix", "swify", "routine"]);
  assert.deepEqual(groupByLane([], "all"), []);
});

test("threads: state is failed on an error, waiting until answered", () => {
  assert.equal(stateOf({ status: "waiting", messages: [{}] }), "waiting");
  assert.equal(stateOf({ status: "answered", messages: [{}, { error: true }] }), "failed");
  assert.equal(stateOf({ messages: [] }), "answered");
});

test("threads: unread only when Felix spoke after she last looked, and never for older activity on a first visit", () => {
  const seen = { since: "2026-12-08T09:00:00Z", at: {} as Record<string, string> };
  const old = t("old", "2026-12-08T08:00:00Z");
  const fresh = t("new", "2026-12-08T10:00:00Z");
  assert.equal(isUnread(old, seen), false);
  assert.equal(isUnread(fresh, seen), true);
  assert.equal(isUnread(t("q", "2026-12-08T10:00:00Z", { messages: [{ role: "user", text: "q" }] }), seen), false);
  assert.equal(isUnread(t("w", "2026-12-08T10:00:00Z", { status: "waiting" }), seen), false);
  const read = markSeen(seen, fresh);
  assert.equal(isUnread(fresh, read), false);
  assert.equal(markSeen(read, fresh), read, "same object when nothing changed");
  assert.equal(isUnread({ ...fresh, updated: "2026-12-08T11:00:00Z" }, read), true, "a new reply is unread again");
});

test("threads: preview is one plain line of the last message", () => {
  assert.equal(preview(t("x", "", { messages: [{ role: "felix", text: "**Done.**\n\nSee [[note-a|the note]] and `x`." }] })), "Done. See the note and x.");
  assert.equal(preview(t("x", "", { messages: [{ role: "felix", text: "hi" }, { role: "user", text: "and  you?" }] })), "You: and you?");
  assert.equal(preview(t("x", "", { messages: [] })), "");
});
