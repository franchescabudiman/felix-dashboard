import { errorResponse, localOnly, readBody, writeGuard } from "@/server/felix-dir";
import { syncLaunchd } from "@/server/launchd";
import { createSchedule, readSchedules, toSchedule } from "@/server/schedules";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  try {
    return Response.json((await readSchedules()).entries.map(toSchedule));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Adds a job to schedules.json, then reloads launchd on macOS. */
export async function POST(req: Request) {
  const no = writeGuard(req);
  if (no) return no;
  try {
    const entry = await createSchedule(await readBody(req));
    let launchd = "Not macOS: launchd was not changed.";
    if (process.platform === "darwin") {
      launchd = await syncLaunchd().then((r) => `launchd reloaded (${r.written} loaded).`, (e) => `Saved, but launchd failed: ${e.message}`);
    }
    return Response.json({ schedule: toSchedule(entry), launchd });
  } catch (e) {
    return errorResponse(e);
  }
}
