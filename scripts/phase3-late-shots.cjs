/* Screenshots of approvals when Felix answers slowly, against a fixture Felix folder and the fake claude, every panel Live.
   Usage: node scripts/phase3-late-shots.cjs <felixDir> <baseUrl> <fail|ok|now>
   Start the app first (see README) with FELIX_DIR=<felixDir>, FELIX_CLAUDE_BIN=test/fixtures/fake-claude.mjs,
   FELIX_ICAL_URL=http://127.0.0.1:8765/calendar.ics (the calendar server from README) and:
     fail: FAKE_CLAUDE_WAIT=12000 FAKE_CLAUDE_ERROR="Usage limit reached"  (Felix stops after 12 s, past the 8 s window)
     ok:   FAKE_CLAUDE_WAIT=12000                                         (Felix finishes after 12 s)
     now:  FAKE_CLAUDE_ERROR="Usage limit reached"                        (Felix stops at once: 502)
   Desktop approves the Swify item on the Agent page; mobile approves the top (Felix) item on Home. */
const path = require("path");
const fs = require("fs");
const assert = require("assert/strict");
const { chromium } = require("playwright");

const [felix, base, mode] = [path.resolve(process.argv[2] || ""), process.argv[3], process.argv[4]];
if (!base || !["fail", "ok", "now"].includes(mode)) throw new Error("Usage: node scripts/phase3-late-shots.cjs <felixDir> <baseUrl> <fail|ok|now>");
const out = path.resolve("review/phase3");
const PANELS = ["calendar", "approvals", "subagents", "tasks", "activity", "schedules", "knowledge", "usage", "stats", "conversations"];
const S = "S-20261125-fixture-accounts";
const B = "B-20261126-dec-invoices";
const read = (rel) => fs.readFileSync(path.join(felix, rel), "utf8");
const record = (id) => (fs.existsSync(path.join(felix, ".dashboard/sent-approvals.json")) ? JSON.parse(read(".dashboard/sent-approvals.json"))[id] : undefined);
const LATE = 20000;

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const report = {};
  const swifyBefore = read("swify/memory/blockers.md");

  // Desktop, Agent page, Swify item: Swify's file is never written, whatever happens.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "America/Los_Angeles" });
    await ctx.addInitScript((live) => localStorage.setItem("felix.settings.v3", JSON.stringify({ live, model: "Sonnet", where: "mac" })), PANELS);
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    const shot = async (name) => {
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(out, `${name}-1440x900.png`) });
    };
    await page.goto(base + "/workflow", { waitUntil: "load" });
    const sw = page.locator("section", { hasText: "Connect Swify accounts" }).first();
    await sw.getByRole("button", { name: "Approve" }).click();
    const t0 = Date.now();
    const answer = page.waitForResponse((r) => r.url().endsWith("/api/approvals/decide"), { timeout: LATE });
    await sw.getByRole("button", { name: "Confirm" }).click();
    assert.equal((await answer).status(), mode === "now" ? 502 : 200);
    if (mode !== "now") assert.ok(Date.now() - t0 >= 7500, "the dashboard answered after the 8 s window");
    if (mode === "now") {
      await sw.getByText("Felix was not told. Felix stopped: Usage limit reached.").waitFor();
      await sw.getByRole("button", { name: "Tell Felix again" }).waitFor();
      assert.equal(record(S).state, "unsent");
      await shot("agent-not-told");
    } else {
      await sw.getByText("Sending to Felix. The reply goes to History.").waitFor();
      assert.equal(record(S).state, "sending", "still sending after the 200");
      await shot(`agent-late-${mode}-sending`);
      if (mode === "fail") {
        await sw.getByText("Felix did not finish. Felix stopped: Usage limit reached.").waitFor({ timeout: LATE });
        await sw.getByRole("button", { name: "Tell Felix again" }).waitFor();
        assert.equal(record(S).state, "unsent");
        await shot("agent-late-fail");
      } else {
        await page.getByText(`Sent Felix “Approved ${S} (Swify)”. The reply goes to History.`).waitFor({ timeout: LATE });
        await page.waitForFunction(() => !document.body.innerText.includes("Connect Swify accounts"), null, { timeout: 5000 });
        assert.equal(record(S).state, "sent");
        await shot("agent-late-ok");
      }
    }
    assert.equal(read("swify/memory/blockers.md"), swifyBefore);
    report["1440x900"] = { consoleErrors: errors };
    await ctx.close();
  }

  // Mobile, Home card, Felix's money item: the status line changes once; the note stays with that item.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "America/Los_Angeles" });
    await ctx.addInitScript((live) => localStorage.setItem("felix.settings.v3", JSON.stringify({ live, model: "Sonnet", where: "mac" })), PANELS);
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    const card = page.locator("section", { hasText: "Needs approval" }).first();
    const shot = async (name) => {
      await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(out, `${name}-390x844.png`) });
    };
    await page.goto(base + "/?adaptive=0&particles=20000", { waitUntil: "load" });
    await card.getByText("Send 12 December invoices to Swify clients").waitFor();
    await card.getByRole("button", { name: "Approve" }).click();
    const answer = page.waitForResponse((r) => r.url().endsWith("/api/approvals/decide"), { timeout: LATE });
    await card.getByRole("button", { name: "Confirm · $3,480" }).click();
    assert.equal((await answer).status(), mode === "now" ? 502 : 200);
    if (mode === "now") {
      await card.getByText("Status saved, but Felix was not told. Felix stopped: Usage limit reached.").waitFor();
      await card.getByRole("heading", { name: "Send 12 December invoices to Swify clients" }).waitFor();
      await card.getByRole("button", { name: "Tell Felix again" }).click();
      await page.waitForTimeout(1500);
      assert.equal(await card.getByText("Status saved, but Felix was not told.").count(), 1, "one failure line, on the failed item");
      await shot("home-not-told");
    } else {
      await card.getByText("Sending to Felix. The reply goes to History.").waitFor();
      assert.equal(record(B).state, "sending", "still sending after the 200");
      await shot(`home-late-${mode}-sending`);
      if (mode === "fail") {
        await card.getByText("Status saved, but Felix did not finish. Felix stopped: Usage limit reached.").waitFor({ timeout: LATE });
        await card.getByRole("button", { name: "Tell Felix again" }).waitFor();
        await shot("home-late-fail");
      } else {
        // The next item is on top now; the note names the item it is about.
        await card.getByText(`Send 12 December invoices to Swify clients: Sent Felix “Approved ${B}”.`).waitFor({ timeout: LATE });
        await card.getByText("Use Obsidian for meeting notes").waitFor();
        await shot("home-late-ok");
      }
    }
    assert.match(read("memory/blockers.md"), /id: B-20261126-dec-invoices[\s\S]*?status: approved {6}#/);
    report["390x844"] = { consoleErrors: errors };
    await ctx.close();
  }
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  // The only console errors allowed are the browser's own log lines for the intended 502s.
  const unexpected = Object.values(report).flatMap((r) => r.consoleErrors).filter((e) => !(mode === "now" && /status of 502/.test(e)));
  if (unexpected.length) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
