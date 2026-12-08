/* Dual-mode screenshots and flow checks (Phase 3b), against fixtures only.
   Usage: node scripts/phase3b-shots.cjs mac         <macUrl> <felixDir> <claudeLog>
          node scripts/phase3b-shots.cjs cloud       <cloudUrl> <fakeBase> <accessToken>
          node scripts/phase3b-shots.cjs cloud-empty <cloudUrl> <fakeBase> <accessToken>
   cloud-empty: a first visit (no saved settings) to a fresh cloud setup: fixture made with --empty, no wake-up routine.
   mac:   the Next server started with FELIX_DIR=<felixDir> FELIX_CLAUDE_BIN=test/fixtures/fake-claude.mjs FAKE_CLAUDE_LOG=<claudeLog>.
   cloud: scripts/cloud-local.mjs (the built worker) pointed at test/fixtures/fake-cloud.mjs; open it as http://felix.localhost:<port>
          so the page does not count as "this Mac". See docs/cloud-deploy.md, "Testing". Saves to review/phase3b/. */
const path = require("path");
const fs = require("fs");
const assert = require("assert/strict");
const { chromium } = require("playwright");

const [mode, base, arg3, arg4] = process.argv.slice(2);
if (!["mac", "cloud", "cloud-empty"].includes(mode) || !base) throw new Error("Usage: see the top of this file.");
const cloud = mode !== "mac";
const out = path.resolve("review/phase3b");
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
    // Signed in through (fake) Cloudflare Access: the cookie every request carries, service worker included.
    if (cloud) await ctx.addCookies([{ name: "CF_Authorization", value: arg4, url: base }]);
    if (mode !== "cloud-empty") await ctx.addInitScript(([live, where]) => localStorage.setItem("felix.settings.v3", JSON.stringify({ live, where })), [PANELS, mode]);
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    const shot = async (name) => {
      await settle(page);
      await page.screenshot({ path: path.join(out, `${mode}-${name}-${s.tag}.png`) });
    };

    if (mode === "cloud-empty") {
      // A first visit: every panel is live (no demo data) and each empty one says why in one line.
      const DEMO = ["Comparing AI chip roadmaps", "Log YUMA hours to sheet", "Draft Swify December invoices", "Morning briefing"];
      const noDemo = async () => { for (const t of DEMO) assert.equal(await page.getByText(t).count(), 0, `demo text shown: ${t}`); };
      await page.goto(base + `/?adaptive=0&particles=${s.particles}`, { waitUntil: "load" });
      await page.getByText("Send 12 December invoices to Swify clients").waitFor();
      if (!s.mobile) await page.getByText("No live activity yet: Felix's activity log isn't switched on in the cloud.").waitFor();
      assert.equal(await page.getByRole("button", { name: "Speak to Felix" }).count(), 0, "no voice demo in live mode");
      const open = page.getByRole("link", { name: "Open in Claude" }).first();
      assert.equal(await open.getAttribute("href"), "https://claude.ai/code/session_main_fake");
      assert.ok((await open.boundingBox()).height >= 30, "Open in Claude is a real button, not a tiny link");
      await noDemo();
      await shot("home");
      // No wake-up routine: an honest note; Felix answers at its next turn; Open in Claude is the instant path.
      await page.getByLabel("Ask Felix").fill("Are you there?");
      await page.keyboard.press("Enter");
      // Sending opens the new thread in Threads; no wake-up, so the line under the message says so.
      await page.waitForURL(/\/threads\?t=/);
      await page.getByText("Waiting for Felix to start").last().waitFor();
      await page.getByText(/Saved for Felix · sent .*Felix answers at its next turn, the next time it runs\. For an answer now, open Felix in Claude\./).waitFor();
      await page.locator("section[aria-label^='Thread:']").getByRole("link", { name: "Open in Claude" }).waitFor();
      await shot("home-chat");
      await page.goto(base + "/workflow#approvals", { waitUntil: "load" });
      await page.getByText("Pick a way to connect Swify's Gmail and Drive").waitFor();
      assert.ok(await page.getByText("No live activity yet: Felix's activity log isn't switched on in the cloud.").count() >= 1);
      await page.getByText("No tasks yet.").waitFor();
      await noDemo();
      await shot("agent");
      await page.goto(base + "/settings", { waitUntil: "load" });
      await page.getByText("GitHub · franchescabudiman/felix (main)").waitFor();
      assert.equal(await page.getByRole("switch", { name: "Demo data" }).getAttribute("aria-checked"), "false");
      assert.equal(await page.locator("h1 ~ span", { hasText: "Demo data" }).count(), 0, "no Demo data badge");
      await shot("settings");
      report[s.tag] = { consoleErrors: errors };
      await ctx.close();
      continue;
    }

    // Settings: the switch. Mac: both choices work. Cloud site: "This Mac" stays off (no local server there).
    await page.goto(base + "/settings", { waitUntil: "load" });
    const group = page.getByRole("group", { name: "Where Felix runs" });
    await group.waitFor();
    if (mode === "mac") {
      await group.getByRole("button", { name: "This Mac" }).and(page.locator(":not([disabled])")).waitFor();
      assert.equal(await group.getByRole("button", { name: "This Mac" }).getAttribute("aria-pressed"), "true");
      await page.getByText(/set with FELIX_DIR/).waitFor();
    } else {
      assert.equal(await group.getByRole("button", { name: "Cloud" }).getAttribute("aria-pressed"), "true");
      assert.equal(await group.getByRole("button", { name: "This Mac" }).isDisabled(), true);
      await page.getByText("GitHub · franchescabudiman/felix (main)").waitFor();
    }
    await shot("settings");

    // Home: approvals, calendar, subagents from the event log.
    await page.goto(base + `/?adaptive=0&particles=${s.particles}`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__orbStats && window.__orbStats().frames > 30, null, { timeout: 90000 });
    await page.getByText("Send 12 December invoices to Swify clients").waitFor();
    await shot("home");
    if (mode === "cloud") {
      // Chat with the wake-up routine set: each message is saved, then the (fake) main lane is woken. Sending opens the
      // thread in Threads, where each message keeps its own line and its own check for progress and the reply.
      await page.getByRole("link", { name: "Open in Claude" }).first().waitFor();
      await page.getByLabel("Ask Felix").fill("What is on my schedule today?");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/threads\?t=/);
      const thread = page.locator("section[aria-label^='Thread:']");
      await thread.getByText(/Sent · Felix is on it/).first().waitFor();
      await thread.getByText(/Waiting for Felix to start/).first().waitFor();
      // A second message while the first waits: each keeps its own slot.
      await page.getByLabel("Ask Felix").fill("And tomorrow?");
      await page.keyboard.press("Enter");
      await thread.getByText(/Sent · Felix is on it/).nth(1).waitFor({ timeout: 15000 });
      const state = await (await fetch(`${arg3}/_fake/state`)).json();
      assert.ok(state.fires.slice(-2).every((f) => /^dashboard note c\d+-\d+$/.test(f.text)), "the wake-up never carries the message");
      // Felix reports a step: the first message's line becomes "Working: <step>" (the status file Felix pushes).
      const turn = state.fires.at(-2).text.replace("dashboard note ", "");
      await fetch(`${arg3}/_fake/commit`, { method: "POST", body: JSON.stringify({ path: `memory/inbox/status/${turn}.json`, content: JSON.stringify({ state: "working", step: "Reading memory/now.md", at: new Date().toISOString() }) }) });
      await page.getByText("Working: Reading memory/now.md").last().waitFor({ timeout: 15000 });
      await shot("home-chat-waiting");
      await thread.getByText("Fake Felix reply to: What is on my schedule today?").waitFor({ timeout: 40000 });
      await thread.getByText("Fake Felix reply to: And tomorrow?").waitFor({ timeout: 40000 });
      const text = (await thread.innerText()).replace(/\s+/g, " ");
      let pos = 0; // each line appears after the one before it
      for (const t of ["What is on my schedule today?", "Fake Felix reply to: What is on my schedule today?", "And tomorrow?", "Fake Felix reply to: And tomorrow?"]) {
        const at = text.indexOf(t, pos);
        assert.ok(at >= 0, `thread order wrong at "${t}": ${text}`);
        pos = at + t.length;
      }
      await shot("home-chat-reply");
    }

    // Agent: approvals and manual work.
    await page.goto(base + "/workflow#approvals", { waitUntil: "load" });
    const manual = page.locator("section", { hasText: "Export the laser-cut decor files from Rhino" }).first();
    await manual.waitFor();
    await page.getByText("Your Mac is on it.").waitFor();
    if (cloud) {
      await manual.getByText("Waiting for your Mac.").waitFor();
      // The link only works on the Mac, so phones do not show it.
      if (s.mobile) assert.equal(await manual.locator('a[href="http://localhost:3000/workflow"]').isVisible(), false);
      else assert.equal(await manual.getByRole("link", { name: "Open on my Mac" }).getAttribute("href"), "http://localhost:3000/workflow");
    }
    await shot("agent");

    if (mode === "mac" && !s.mobile) {
      // Run on this Mac: a confirm tap that shows exactly what is sent, then Felix on this Mac gets only id + handoff path.
      await manual.getByRole("button", { name: "Run on this Mac" }).click();
      await manual.getByText("Will tell Felix on this Mac: follow outputs/handoffs/2026-11-26-rhino-export.md.").waitFor();
      await manual.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await shot("agent-manual-confirm");
      await manual.getByRole("button", { name: "Confirm" }).click();
      await page.getByText("Sent Felix on this Mac “Manual work M-20261126-rhino-export”").waitFor();
      await manual.getByText(/Sent to Felix on this Mac|Sending to Felix on this Mac/).waitFor();
      const log = fs.readFileSync(arg4, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      assert.match(log.at(-1).stdin, /^Manual work M-20261126-rhino-export: follow outputs\/handoffs\/2026-11-26-rhino-export\.md\./);
      assert.deepEqual(log.at(-1).args.slice(-2), ["--model", "sonnet"]);
      await manual.getByText("Sent to Felix on this Mac. It marks the item picked up when it starts.").waitFor({ timeout: 10000 });
      await manual.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await shot("agent-manual-sent");
    }

    if (mode === "cloud") {
      const banner = page.locator("section", { hasText: "Send 12 December invoices to Swify clients" }).first();
      if (!s.mobile) {
        // Schedules: saved to schedules.json in the (fake) repo; the UI says Felix makes the cloud task.
        await page.getByRole("button", { name: "New scheduled job" }).click();
        await page.getByLabel("What").fill("Morning briefing");
        await page.getByRole("button", { name: "Add" }).click();
        await page.getByText("Felix creates the cloud task at its next turn.").waitFor();
        const sched = await (await fetch(`${arg3}/_fake/file?path=schedules.json`)).json();
        assert.equal(sched.at(-1).schedule, "daily 07:00");
        // A/B/C: one button per option, the recommended one marked; the second tap names the choice.
        const opt = page.locator("section", { hasText: "Pick a way to connect Swify's Gmail and Drive" }).first();
        await opt.getByRole("button", { name: /^A · Research another route/ }).getByText("Recommended").waitFor();
        await opt.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await shot("agent-options");
        // Reject on an options block also asks for a second tap.
        await opt.getByRole("button", { name: "Reject", exact: true }).click();
        await opt.getByText('Will do: reject all options. Tells Felix "Rejected B-20261127-pick-route".').waitFor();
        await opt.getByRole("button", { name: "Cancel" }).click();
        await opt.getByRole("button", { name: /^B · Reconnect/ }).click();
        await opt.getByText('Will do: Option B · Reconnect the existing Gmail+Drive connectors to admin@. Tells Felix "Approved B-20261127-pick-route (choice B)".').waitFor();
        await shot("agent-options-confirm");
        await opt.getByRole("button", { name: "Confirm" }).click();
        await opt.getByText("Approved and saved. Felix sees it at its next turn.").waitFor();
        const file = await (await fetch(`${arg3}/_fake/file?path=memory/blockers.md`)).text();
        assert.match(file, /id: B-20261127-pick-route[\s\S]*?status: approved\n  choice: B\n  ```/);
      } else {
        // Approve with the second tap: one commit that changes only the status line; then "saved", then "picked up".
        const before = await (await fetch(`${arg3}/_fake/file?path=memory/blockers.md`)).text();
        await banner.getByRole("button", { name: "Approve" }).click();
        await banner.getByRole("button", { name: "Confirm · $3,480" }).click();
        await banner.getByText("Approved and saved. Felix sees it at its next turn.").waitFor();
        const after = await (await fetch(`${arg3}/_fake/file?path=memory/blockers.md`)).text();
        assert.equal(after, before.replace("status: pending      # pending / approved / rejected", "status: approved      # pending / approved / rejected"));
        await banner.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await shot("agent-saved");
        await fetch(`${arg3}/_fake/commit`, { method: "POST", body: JSON.stringify({ path: "memory/log/2026-11-26.md", content: "- Approved B-20261126-dec-invoices: sending now.\n" }) });
        await page.reload({ waitUntil: "load" });
        await banner.getByText("Approved. Felix picked it up.").waitFor({ timeout: 70000 });
        await banner.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await shot("agent-picked-up");
      }

      await page.goto(base + "/knowledge", { waitUntil: "load" });
      await page.getByText(/notes ·/).waitFor();
      await shot("knowledge");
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
