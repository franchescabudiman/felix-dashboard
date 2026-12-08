import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { nextRun, parseSchedule, validateEntry } from "../src/data/schedule-spec.ts";
import { plist, syncLaunchd } from "../src/server/launchd.ts";
import { createSchedule, readSchedules, schedulesFile } from "../src/server/schedules.ts";
import { tempFelix } from "./helpers.ts";

test("schedule strings: daily, weekdays, weekly and cron-lite", () => {
  assert.deepEqual(parseSchedule("daily 07:00"), { intervals: [{ Minute: 0, Hour: 7 }], when: "Daily · 7:00 AM" });
  assert.equal(parseSchedule("weekdays 17:30").intervals.length, 5);
  assert.deepEqual(parseSchedule("Weekly MON 08:05"), { intervals: [{ Minute: 5, Hour: 8, Weekday: 1 }], when: "Mon · 8:05 AM" });
  assert.deepEqual(parseSchedule("0 7 * * 1-5").intervals.map((i) => i.Weekday), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseSchedule("30 9,18 1 * 7").intervals, [{ Minute: 30, Hour: 9, Day: 1, Weekday: 0 }, { Minute: 30, Hour: 18, Day: 1, Weekday: 0 }]);
  assert.equal(parseSchedule("0 0 * * 0").when, "Cron · 0 0 * * 0");
});

test("schedule strings: refuses bad times, every-minute crons and too many runs", () => {
  for (const bad of ["daily 7", "daily 24:00", "weekly funday 07:00", "* 7 * * *", "0 * * * *", "*/5 7 * * *", "0 7 32 * *", "0 7 * *", "hourly", "0,1,2,3,4,5,6,7,8,9 1,2,3,4,5 * * *"]) {
    assert.throws(() => parseSchedule(bad), Error, bad);
  }
});

test("entries: name, prompt and schedule are validated", () => {
  assert.deepEqual(validateEntry({ name: " Morning brief ", prompt: "Brief me", schedule: "daily 07:00" }), { name: "Morning brief", prompt: "Brief me", schedule: "daily 07:00" });
  assert.throws(() => validateEntry({ name: "", prompt: "x", schedule: "daily 07:00" }), /name/);
  assert.throws(() => validateEntry({ name: "a".repeat(81), prompt: "x", schedule: "daily 07:00" }), /name/);
  assert.throws(() => validateEntry({ name: "a", prompt: "", schedule: "daily 07:00" }), /Felix should do/);
  assert.throws(() => validateEntry({ name: "a", prompt: "--dangerously-skip-permissions", schedule: "daily 07:00" }), /dash/);
  assert.throws(() => validateEntry({ name: "a\u0007", prompt: "x", schedule: "daily 07:00" }), /control/);
  assert.throws(() => validateEntry({ name: "a", prompt: "x", schedule: "sometimes" }));
});

test("schedules.json: created as [] only when missing; create keeps other entries", async () => {
  const f = tempFelix();
  assert.ok(!fs.existsSync(schedulesFile()));
  assert.deepEqual(await readSchedules(), { entries: [], invalid: 0 });
  assert.equal(fs.readFileSync(path.join(f, "schedules.json"), "utf8"), "[]\n");
  fs.writeFileSync(schedulesFile(), JSON.stringify([{ id: "broken", name: "", prompt: "", schedule: "x", note: "kept" }]));
  const e = await createSchedule({ name: "Swify weekly P&L", prompt: "Prepare the Swify weekly P&L", schedule: "weekly mon 08:00" });
  assert.match(e.id, /^swify-weekly-p-l-[0-9a-f]{4}$/);
  const list = JSON.parse(fs.readFileSync(schedulesFile(), "utf8"));
  assert.equal(list[0].note, "kept");
  assert.equal(list.length, 2);
  const r = await readSchedules();
  assert.equal(r.entries.length, 1);
  assert.equal(r.invalid, 1);
  await assert.rejects(createSchedule({ name: "x", prompt: "y", schedule: "every minute" }), (err: any) => err.status === 400);
});

test("launchd plist: no shell, escaped task, calendar intervals, logs in .dashboard", async () => {
  const p = plist({ id: "brief-ab12", name: "Brief", prompt: `Say "hi" & <check> $(rm -rf ~)`, schedule: "weekdays 07:00" }, { claude: "/usr/local/bin/claude", felix: "/Users/f/felix", logDir: "/Users/f/felix/.dashboard" });
  assert.match(p, /<key>Label<\/key><string>com\.felix\.schedule\.brief-ab12<\/string>/);
  assert.match(p, /<string>\/usr\/local\/bin\/claude<\/string>\n {6}<string>-p<\/string>\n {6}<string>--permission-mode<\/string>\n {6}<string>auto<\/string>\n {6}<string>--model<\/string>\n {6}<string>sonnet<\/string>\n {6}<string>Say "hi" &amp; &lt;check&gt; \$\(rm -rf ~\)<\/string>/);
  assert.ok(!/\/bin\/sh|bash -c/.test(p), "no shell");
  assert.equal(p.match(/<key>Weekday<\/key>/g)!.length, 5);
  assert.match(p, /<key>WorkingDirectory<\/key><string>\/Users\/f\/felix<\/string>/);
  assert.match(p, /<string>\/Users\/f\/felix\/\.dashboard\/schedule-brief-ab12\.log<\/string>/);
  tempFelix();
  await createSchedule({ name: "Brief", prompt: "Brief me", schedule: "daily 07:00" });
  const out: string[] = [];
  const r = await syncLaunchd({ dryRun: true, log: (s) => out.push(s) });
  assert.equal(r.dryRun, true);
  assert.match(out.join("\n"), /would write 1 plist/);
});

test("nextRun: the next daily, weekday and weekly time after now; none for no intervals", () => {
  const from = new Date(2026, 11, 8, 10, 0); // Tue 8 Dec 2026, 10:00
  assert.deepEqual(nextRun(parseSchedule("daily 07:00").intervals, from), new Date(2026, 11, 9, 7, 0));
  assert.deepEqual(nextRun(parseSchedule("daily 17:30").intervals, from), new Date(2026, 11, 8, 17, 30));
  assert.deepEqual(nextRun(parseSchedule("weekdays 09:00").intervals, new Date(2026, 11, 11, 10, 0)), new Date(2026, 11, 14, 9, 0), "Friday morning to Monday");
  assert.deepEqual(nextRun(parseSchedule("weekly mon 07:00").intervals, from), new Date(2026, 11, 14, 7, 0));
  assert.equal(nextRun([], from), null);
});
