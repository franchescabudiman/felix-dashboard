import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const FIXTURES = path.resolve(import.meta.dirname, "fixtures");
/** Felix's real folder next to this repo (read-only in tests). */
export const REAL_FELIX = process.env.REAL_FELIX_DIR || path.resolve(import.meta.dirname, "../../felix");

/** A throwaway copy of the fixture Felix folder, set as FELIX_DIR. */
export function tempFelix(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "felix-fixture-"));
  fs.cpSync(path.join(FIXTURES, "felix"), dir, { recursive: true });
  process.env.FELIX_DIR = dir;
  return dir;
}
