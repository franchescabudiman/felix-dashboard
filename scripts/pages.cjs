/* Phase 2 screenshots of every page at both sizes. Usage: node scripts/pages.cjs [dir] [baseUrl]
   Needs the app running with FELIX_DIR set (npm run start). */
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");

const out = path.resolve(process.argv[2] || "review/phase2");
const base = process.argv[3] || "http://127.0.0.1:3000";
fs.mkdirSync(out, { recursive: true });
const sizes = [
  { tag: "1440x900", width: 1440, height: 900, dpr: 1 },
  { tag: "390x844", width: 390, height: 844, dpr: 2, mobile: true },
];
const pages = [["home", "/?particles=" + 0], ["agent", "/workflow"], ["knowledge", "/knowledge"], ["businesses", "/businesses"], ["settings", "/settings"]];

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const report = {};
  for (const s of sizes) {
    const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr, hasTouch: !!s.mobile, isMobile: !!s.mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    for (const [name, url] of pages) {
      await page.goto(base + url.replace("particles=0", "particles=" + (s.mobile ? 20000 : 60000)), { waitUntil: "networkidle" });
      if (name === "home") await page.waitForFunction(() => window.__orbStats && window.__orbStats().frames > 30, null, { timeout: 90000 });
      if (name === "knowledge") await page.waitForFunction(() => window.__kgStats, null, { timeout: 60000 });
      await page.waitForTimeout(2500);
      await page.screenshot({ path: path.join(out, `${name}-${s.tag}.png`) });
      if (name === "knowledge") {
        report[s.tag] = { kg: await page.evaluate(() => window.__kgStats()) };
        await page.getByLabel("Search memory").fill("swify");
        await page.keyboard.press("Enter");
        await page.waitForTimeout(1800);
        await page.screenshot({ path: path.join(out, `knowledge-selected-${s.tag}.png`) });
      }
    }
    report[s.tag].consoleErrors = errors;
    await ctx.close();
  }
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
