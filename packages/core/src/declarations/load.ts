import { join } from "node:path";
import type { AppFacts } from "../types.js";
import { exists, readText } from "../util/fs.js";
import { parseAppPrivacy, parseDataSafetyCsv } from "./parse.js";

/** Where a repo keeps its store declarations so the CLI and Action can compare them offline. */
export const APP_PRIVACY_FILE = ".shipcheck/app-privacy.json";
export const DATA_SAFETY_FILE = ".shipcheck/data-safety.csv";

/** Attach declarations found next to the scanned project. Problems become notAudited notes, never crashes. */
export function attachDeclarationFiles(facts: AppFacts, root: string): AppFacts {
  if (facts.ios) {
    const path = join(root, APP_PRIVACY_FILE);
    if (exists(path)) {
      const r = parseAppPrivacy(readText(path) ?? "", APP_PRIVACY_FILE);
      if (r.ok) facts.storeDeclarations = { ...facts.storeDeclarations, appStore: r.declaration };
      else facts.notAudited.push(`${APP_PRIVACY_FILE} couldn't be read, so the privacy label wasn't compared: ${r.error}`);
    }
  }
  if (facts.android) {
    const path = join(root, DATA_SAFETY_FILE);
    if (exists(path)) {
      const r = parseDataSafetyCsv(readText(path) ?? "", DATA_SAFETY_FILE);
      if (r.ok) facts.storeDeclarations = { ...facts.storeDeclarations, googlePlay: r.declaration };
      else facts.notAudited.push(`${DATA_SAFETY_FILE} couldn't be read, so the Data safety form wasn't compared: ${r.error}`);
    }
  }
  return facts;
}
