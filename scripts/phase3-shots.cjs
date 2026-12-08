/* Phase 3 screenshots with every panel on Live, against a fixture Felix folder and the fake claude.
   Usage: node scripts/phase3-shots.cjs <felixDir> [baseUrl] [calendarUrl]
   Start the app first with FELIX_DIR=<felixDir> FELIX_CLAUDE_BIN=test/fixtures/fake-claude.mjs (see README). */
const path = require("path");
const fs = require("fs");
const assert = require("assert/strict");
const { chromium } = require("playwright");

const felix = path.resolve(process.argv[2] || "");
const base = process.argv[3] || "http://127.0.0.1:3100";
const cal = process.argv[4] || "http://127.0.0.1:8765/basic.ics";
const out = path.resolve("review/phase3");
fs.mkdirSync(out, { recursive: true });
const PANELS = ["calendar", "approvals", "subagents", "tasks", "activity", "schedules", "knowledge", "usage", "stats", "conversations"];
const sizes = [
  { tag: "1440x900", width: 1440, height: 900, dpr: 1, particles: 60000 },
  { tag: "390x844", width: 390, height: 844, dpr: 2, mobile: true, particles: 20000 },
];
const settle = (page) => page.waitForTimeout(1500);

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const report = {};
  for (const s of sizes) {
    const ctx = await browser.newContext({
      viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr, hasTouch: !!s.mobile, isMobile: !!s.mobile, timezoneId: "America/Los_Angeles",
    });
    await ctx.addInitScript((live) => localStorage.setItem("felix.settings.v3", JSON.stringify({ live, model: "Sonnet", where: "mac" })), PANELS);
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    const shot = async (name) => {
      await settle(page);
      await page.screenshot({ path: path.join(out, `${name}-${s.tag}.png`) });
    };

    // Settings: real health per source; save the calendar link through the form (desktop run).
    await page.goto(base + "/settings", { waitUntil: "load" });
    await page.getByText("Connected sources").waitFor();
    if (!s.mobile) {
      await page.getByLabel("Private calendar link").fill(cal);
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("Saved.").waitFor();
      await page.locator("#calendar").getByText(`Linked to ${new URL(cal).host}`).waitFor();
    }
    await shot("settings");
    await page.locator("#calendar").scrollIntoViewIfNeeded();
    await page.evaluate(() => document.getElementById("calendar").scrollIntoView({ block: "start" }));
    await shot("settings-sources");
    await page.locator("#usage").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot("settings-usage");

    // Home: Up next from the iCal fixture, the money approval, subagents from the event log.
    await page.goto(base + `/?adaptive=0&particles=${s.particles}`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__orbStats && window.__orbStats().frames > 30, null, { timeout: 90000 });
    await page.getByText("Send 12 December invoices to Swify clients").waitFor();
    await page.getByText("Compare AI chip roadmaps").or(page.getByText("Draft 2 client replies")).first().waitFor();
    // The fixture calendar is dated late Nov 2026, so check that Up next lists events rather than one by name.
    if (!s.mobile) await page.locator("section", { hasText: "Up next" }).locator("time").first().waitFor();
    await shot("home");
    await page.getByLabel("Ask Felix").fill("What is on my schedule today?");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.body.innerText.includes("Pilates at 6:00 PM."), null, { timeout: 20000 });
    await shot("home-conversation");
    await page.keyboard.press("Escape");

    // Usage popover.
    await page.getByRole("button", { name: /Usage limits/ }).click();
    await page.getByText("34%").waitFor();
    await shot("home-usage");
    await page.keyboard.press("Escape");

    // Agent: tasks and activity from events.jsonl, approvals from both blockers files.
    await page.goto(base + "/workflow", { waitUntil: "load" });
    await page.getByText("Fix booking form validation").waitFor();
    await shot("agent");
    if (!s.mobile) {
      await page.getByRole("button", { name: "New", exact: true }).click();
      await page.getByLabel("What").fill("Morning briefing");
      await page.getByLabel("Time").fill("07:00");
      await page.getByRole("button", { name: "Add" }).click();
      await page.getByText("Daily · 7:00 AM").waitFor();
      const sched = JSON.parse(fs.readFileSync(path.join(felix, "schedules.json"), "utf8"));
      assert.equal(sched.at(-1).schedule, "daily 07:00");
      await page.getByRole("tab", { name: "History" }).click();
      await page.getByRole("button", { name: /Scrape supplier prices/ }).click();
      await page.getByText("WebFetch").waitFor();
      await shot("agent-history");
      await page.getByRole("tab", { name: "Running" }).click();
    }
    const banner = page.locator("section", { hasText: "Send 12 December invoices to Swify clients" }).first();
    await banner.getByRole("button", { name: "Review" }).click();
    await page.getByText("Totals match the bookings export").waitFor();
    await banner.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot("agent-review");
    await banner.getByRole("button", { name: "Review" }).click();
    await banner.getByRole("button", { name: "Approve" }).click();
    await banner.getByText("Amount: $3,480.").waitFor();
    await banner.getByRole("button", { name: "Confirm · $3,480" }).waitFor();
    await shot("agent-confirm");
    if (!s.mobile) {
      await banner.getByRole("button", { name: "Cancel" }).click();
    } else {
      // Second tap: writes status in Felix's blockers.md, then the fake Felix gets "Approved {id}".
      const before = fs.readFileSync(path.join(felix, "memory/blockers.md"), "utf8");
      await banner.getByRole("button", { name: "Confirm · $3,480" }).click();
      await page.getByText("Sent Felix “Approved B-20261126-dec-invoices”").waitFor();
      const after = fs.readFileSync(path.join(felix, "memory/blockers.md"), "utf8");
      assert.equal(after, before.replace("status: pending      # pending / approved / rejected", "status: approved      # pending / approved / rejected"));
      await page.waitForFunction(() => !document.body.innerText.includes("Send 12 December invoices to Swify clients"), null, { timeout: 10000 });
      await shot("agent-approved");
      // Swify item: Felix's file untouched, Swify's never written.
      const swifyBefore = fs.readFileSync(path.join(felix, "swify/memory/blockers.md"), "utf8");
      await page.waitForTimeout(800); // the fake Felix reply finishes, freeing the runner
      const sw = page.locator("section", { hasText: "Connect Swify accounts" }).first();
      await sw.getByRole("button", { name: "Reject" }).click();
      await page.getByText("Sent Felix “Rejected S-20261125-fixture-accounts (Swify)”").waitFor();
      assert.equal(fs.readFileSync(path.join(felix, "swify/memory/blockers.md"), "utf8"), swifyBefore);
      await page.getByRole("button", { name: /Usage limits/ }).waitFor();
    }

    report[s.tag] = { consoleErrors: errors };
    await ctx.close();
  }
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (Object.values(report).some((r) => r.consoleErrors.length)) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
