import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { FIXTURES, tempFelix } from "./helpers.ts";

process.env.TZ = "America/Los_Angeles"; // all-day events are local dates
const { upcoming, upNext, saveUrl, checkUrl, calendarHealth } = await import("../src/server/ical.ts");
const ICS = fs.readFileSync(path.join(FIXTURES, "calendar.ics"), "utf8");
const NOW = new Date("2026-11-26T20:00:00Z"); // noon in Los Angeles

test("next 3: time zones, repeats, cancelled and past events", () => {
  const items = upcoming(ICS, NOW, 3);
  assert.deepEqual(items.map((i) => [i.title, i.start, i.isNext]), [
    ["Design review, v2", "2026-11-26T23:30:00.000Z", true],
    ["Pilates", "2026-11-27T02:00:00.000Z", false],
    ["Swify client call", "2026-11-27T04:00:00.000Z", false],
  ]);
});

test("all-day events, EXDATE and moved repeats", () => {
  const items = upcoming(ICS, NOW, 10);
  const day = items.find((i) => i.title === "Day off")!;
  assert.equal(day.allDay, true);
  assert.equal(day.start, "2026-11-27T08:00:00.000Z");
  const pilates = items.filter((i) => i.title.startsWith("Pilates")).map((i) => `${i.title}@${i.start}`);
  assert.deepEqual(pilates.slice(0, 3), ["Pilates@2026-11-27T02:00:00.000Z", "Pilates (moved)@2026-12-11T03:00:00.000Z", "Pilates@2026-12-18T02:00:00.000Z"]);
  assert.ok(!items.some((i) => i.title === "Cancelled call" || i.title.startsWith("Breakfast")));
  assert.ok(!items.some((i) => i.start.startsWith("2026-12-04")), "EXDATE skipped");
});

test("an event in progress still counts; broken files throw", () => {
  assert.equal(upcoming(ICS, new Date("2026-11-26T23:45:00Z"), 1)[0].title, "Design review, v2");
  assert.throws(() => upcoming("not a calendar", NOW));
});

test("link: webcal becomes https; only http(s); saved owner-only; fetched and cached", async () => {
  assert.equal(checkUrl("webcal://p01-caldav.icloud.com/published/2/abc"), "https://p01-caldav.icloud.com/published/2/abc");
  assert.throws(() => checkUrl("file:///etc/passwd"));
  assert.throws(() => checkUrl("nope"));
  const f = tempFelix();
  delete process.env.FELIX_ICAL_URL;
  assert.deepEqual(await upNext(), { setup: true, items: [] });
  assert.equal((await calendarHealth()).ok, false);
  let hits = 0;
  const srv = http.createServer((_q, res) => {
    hits++;
    res.end(ICS);
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(srv.address() as any).port}/private/basic.ics`;
  await saveUrl(url);
  assert.equal(fs.statSync(path.join(f, ".dashboard/calendar.json")).mode & 0o777, 0o600);
  const r = await upNext();
  assert.equal(r.setup, false);
  await upNext();
  const h = await calendarHealth();
  assert.equal(h.ok, true);
  assert.ok(!h.reason.includes("/private/"), "health never shows the link path");
  assert.equal(hits, 1, "cached for 10 minutes");
  srv.close();
});
