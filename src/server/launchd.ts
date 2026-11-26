import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseSchedule, type ScheduleEntry } from "../data/schedule-spec.ts";
import { dashDir, felixDir } from "./felix-dir.ts";
import { DEFAULT_MODEL } from "./runner.ts";
import { readSchedules } from "./schedules.ts";

/** Turns schedules.json into launchd agents (~/Library/LaunchAgents/com.felix.schedule.<id>.plist) and reloads them. */
const PREFIX = "com.felix.schedule.";
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function findClaude(): Promise<string | null> {
  const env = process.env.FELIX_CLAUDE_BIN;
  if (env) return (await fs.access(env, fs.constants.X_OK).then(() => true, () => false)) ? env : null;
  for (const dir of [...(process.env.PATH ?? "").split(path.delimiter), path.join(os.homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"]) {
    const p = path.join(dir, "claude");
    if (dir && (await fs.access(p, fs.constants.X_OK).then(() => true, () => false))) return p;
  }
  return null;
}

/** One plist. Runs `claude -p --permission-mode auto <task>` in FELIX_DIR, no shell; logs go to .dashboard/. */
export function plist(e: ScheduleEntry, o: { claude: string; felix: string; logDir: string }): string {
  const args = [o.claude, "-p", "--permission-mode", "auto", "--model", DEFAULT_MODEL, e.prompt];
  const pathEnv = [...new Set([path.dirname(o.claude), path.dirname(process.execPath), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"])].join(":");
  const cal = parseSchedule(e.schedule).intervals
    .map((iv) => `      <dict>\n${Object.entries(iv).map(([k, v]) => `        <key>${k}</key><integer>${v}</integer>`).join("\n")}\n      </dict>`).join("\n");
  const log = xml(path.join(o.logDir, `schedule-${e.id}.log`));
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key><string>${PREFIX}${e.id}</string>
    <key>ProgramArguments</key>
    <array>
${args.map((a) => `      <string>${xml(a)}</string>`).join("\n")}
    </array>
    <key>WorkingDirectory</key><string>${xml(o.felix)}</string>
    <key>EnvironmentVariables</key>
    <dict><key>PATH</key><string>${xml(pathEnv)}</string></dict>
    <key>StartCalendarInterval</key>
    <array>
${cal}
    </array>
    <key>StandardOutPath</key><string>${log}</string>
    <key>StandardErrorPath</key><string>${log}</string>
  </dict>
</plist>
`;
}

const launchctl = (...args: string[]) => new Promise<void>((res, rej) => execFile("launchctl", args, (err) => (err ? rej(err) : res())));

/** Writes and reloads changed plists; unloads and moves away plists whose job left schedules.json. Dry run (or not macOS): prints only. */
export async function syncLaunchd(opts: { dryRun?: boolean; log?: (s: string) => void } = {}) {
  const log = opts.log ?? (() => {});
  const dry = opts.dryRun || process.platform !== "darwin";
  const { entries, invalid } = await readSchedules();
  if (invalid) log(`Skipped ${invalid} invalid entr${invalid === 1 ? "y" : "ies"} in schedules.json.`);
  const claude = (await findClaude()) ?? (dry ? "claude" : null);
  if (!claude) throw new Error("Could not find the claude command. Set FELIX_CLAUDE_BIN to its full path.");
  const o = { claude, felix: felixDir(), logDir: dashDir() };
  const agents = path.join(os.homedir(), "Library/LaunchAgents");
  if (dry) {
    log(`Dry run${process.platform !== "darwin" ? " (not macOS)" : ""}: would write ${entries.length} plist(s) to ${agents}`);
    for (const e of entries) log(`--- ${PREFIX}${e.id}.plist\n${plist(e, o)}`);
    return { written: 0, removed: 0, dryRun: true };
  }
  await fs.mkdir(agents, { recursive: true });
  await fs.mkdir(dashDir(), { recursive: true });
  const uid = `gui/${process.getuid!()}`;
  let written = 0;
  let removed = 0;
  const keep = new Set(entries.map((e) => `${PREFIX}${e.id}.plist`));
  for (const e of entries) {
    const file = path.join(agents, `${PREFIX}${e.id}.plist`);
    const text = plist(e, o);
    if ((await fs.readFile(file, "utf8").catch(() => "")) === text) continue;
    await launchctl("bootout", uid, file).catch(() => {}); // not loaded yet is fine
    await fs.writeFile(file, text, { mode: 0o644 });
    await launchctl("bootstrap", uid, file);
    written++;
    log(`Loaded ${PREFIX}${e.id}`);
  }
  for (const f of await fs.readdir(agents)) {
    if (!f.startsWith(PREFIX) || !f.endsWith(".plist") || keep.has(f)) continue;
    await launchctl("bootout", uid, path.join(agents, f)).catch(() => {});
    const away = path.join(dashDir(), "removed-plists");
    await fs.mkdir(away, { recursive: true });
    await fs.rename(path.join(agents, f), path.join(away, f)); // moved, not deleted
    removed++;
    log(`Unloaded ${f} (moved to ${away})`);
  }
  return { written, removed, dryRun: false };
}
