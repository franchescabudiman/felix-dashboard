/* Phase screenshots + orb measurements. Usage: node scripts/screenshots.cjs [phaseDir] [baseUrl]
   Needs the app running (npm run start). Playwright is preinstalled on the review machine. */
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");

const out = path.resolve(process.argv[2] || "review/phase1");
const base = process.argv[3] || "http://localhost:3000";
fs.mkdirSync(out, { recursive: true });

const sizes = [
  { tag: "1440x900", width: 1440, height: 900, dpr: 1, particles: 60000 },
  { tag: "390x844", width: 390, height: 844, dpr: 2, mobile: true, particles: 20000 },
];

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const report = {};
  for (const s of sizes) {
    const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr, hasTouch: !!s.mobile, isMobile: !!s.mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));

    await page.goto(base + "/?adaptive=0&particles=" + s.particles, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.__orbStats && window.__orbStats().frames > 30, null, { timeout: 90000 });
    await page.waitForTimeout(2500);
    await page.mouse.move(s.width / 2, s.height / 2);
    await page.screenshot({ path: path.join(out, `home-rest-${s.tag}.png`) });

    // Orb numbers after a few seconds of steady running.
    await page.waitForTimeout(4000);
    report[s.tag] = await page.evaluate(() => window.__orbStats());

    // Usage popover.
    await page.getByRole("button", { name: /Usage limits/ }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, `home-usage-${s.tag}.png`) });
    await page.keyboard.press("Escape");

    // Sending opens the new thread in Threads; reply finished.
    await page.getByLabel("Ask Felix").fill("What is on my schedule today?");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/threads\?t=/);
    await page.waitForFunction(() => document.body.innerText.includes("Swify client call 8:00 PM"), null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, `threads-conversation-${s.tag}.png`) });

    report[s.tag].consoleErrors = errors;
    await ctx.close();
  }
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
