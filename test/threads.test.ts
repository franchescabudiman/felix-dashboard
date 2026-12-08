import assert from "node:assert/strict";
import { test } from "node:test";
import type { Conversation } from "../src/data/types.ts";
import { felixNow, groupByLane, isUnread, lanesIn, markSeen, mergeThreads, pendingReply, preview, progressLine, readReplyNow, stateOf, toFollow, waited } from "../src/lib/threads.ts";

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

const T0 = Date.parse("2026-12-08T10:00:00Z");
const prog = (state: string, step: string, at: string) => ({ state, step, at }) as never;

test("progress: waited reads as seconds, minutes, hours", () => {
  assert.deepEqual([0, 42_000, 125_000, 3_725_000, -5].map(waited), ["0s", "42s", "2m 05s", "1h 02m", "0s"]);
});

test("progress: no status yet is waiting to start; started and working show the step; done and error say so", () => {
  const sent = "2026-12-08T10:00:00Z";
  assert.deepEqual(progressLine(null, sent, T0 + 42_000), { phase: "waiting", label: "Waiting for Felix to start", detail: ["42s"] });
  assert.deepEqual(progressLine(prog("started", "", sent), sent, T0 + 5_000), { phase: "working", label: "Working: starting", detail: ["5s"] });
  assert.deepEqual(progressLine(prog("working", "Reading memory", "2026-12-08T10:01:50Z"), sent, T0 + 125_000), { phase: "working", label: "Working: Reading memory", detail: ["2m 05s"] });
  assert.equal(progressLine(prog("done", "Replied", sent), sent, T0).phase, "done");
  assert.deepEqual(progressLine(prog("error", "Build failed", sent), sent, T0), { phase: "error", label: "Error: Build failed", detail: [] });
  assert.equal(progressLine(prog("error", "", sent), sent, T0).label, "Error");
  assert.equal(progressLine(null, "not a date", T0).detail[0], "0s", "a bad date never shows NaN");
});

test("progress: a working line quiet for over 5 minutes says so", () => {
  const l = progressLine(prog("working", "Delegating", "2026-12-08T10:00:00Z"), "2026-12-08T10:00:00Z", T0 + 7 * 60_000);
  assert.deepEqual(l.detail, ["7m 00s", "no update for 7m 00s"]);
});

test("progress: the reply is read every 3rd poll while fast, every 4th when slow, and at once on done or error", () => {
  const w = prog("working", "x", "2026-12-08T10:00:00Z");
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => readReplyNow(w, i, true)), [false, false, true, false, false, true]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => readReplyNow(null, i, false)), [false, false, false, true, false, false, false, true]);
  assert.equal(readReplyNow(prog("done", "", "2026-12-08T10:00:00Z"), 0, false), true, "done is read at once when slow too");
  assert.equal(readReplyNow(prog("done", "", "2026-12-08T10:00:00Z"), 0, true), true);
  assert.equal(readReplyNow(prog("error", "", "2026-12-08T10:00:00Z"), 1, true), true);
});

test("progress: no messages waiting until a thread waits; working beats waiting; one slot per thread", () => {
  const th = (id: string, updated: string, status: string, last: object, extra: object = {}) => ({ id, updated, status, messages: [{ role: "user", text: "q" }, last], ...extra }) as never;
  const wait = (progress?: unknown) => ({ role: "felix", text: "", progress });
  assert.deepEqual(felixNow([], T0), { phase: "idle", label: "Idle", count: 0 });
  assert.equal(felixNow([th("a", "2026-12-08T09:00:00Z", "answered", { role: "felix", text: "hi" })], T0).phase, "idle");
  assert.equal(pendingReply({ status: "answered", messages: [{ role: "felix", text: "" }] }), undefined, "answered threads never wait");
  assert.equal(pendingReply({ status: "waiting", messages: [{ role: "felix", text: "", error: true }] }), undefined, "a failed slot is not waiting");
  const waiting = th("a", "2026-12-08T09:59:00Z", "waiting", wait(null));
  const working = th("b", "2026-12-08T09:58:00Z", "waiting", wait(prog("working", "Checking calendar", "2026-12-08T09:59:50Z")));
  assert.deepEqual(felixNow([waiting], T0), { phase: "waiting", label: "Waiting for Felix to start", count: 1 });
  assert.deepEqual(felixNow([waiting, working], T0), { phase: "working", label: "Working: Checking calendar", count: 2 });
  const mac = th("m", "2026-12-08T09:59:00Z", "waiting", { role: "felix", text: "Today" }, { streaming: true });
  assert.equal(felixNow([mac], T0).label, "Working: writing the reply");
});

test("progress: a page follows only the newest 3 waiting threads under 3 hours old", () => {
  const t = (id: string, updated: string, waitingTurn?: number) => ({ id, title: id, updated, messages: [], waitingTurn }) as never as { id: string };
  const threads = [
    t("old", "2026-12-08T06:59:00Z", 1), // over 3 hours before T0 (10:00)
    t("done", "2026-12-08T09:59:00Z"), // answered: no waitingTurn
    t("a", "2026-12-08T09:00:00Z", 1), t("b", "2026-12-08T09:30:00Z", 2), t("c", "2026-12-08T09:10:00Z", 1), t("d", "2026-12-08T08:00:00Z", 3),
  ];
  assert.deepEqual(toFollow(threads as never, T0).map((c: { id: string }) => c.id), ["b", "c", "a"]);
  assert.deepEqual(toFollow([], T0), []);
});
