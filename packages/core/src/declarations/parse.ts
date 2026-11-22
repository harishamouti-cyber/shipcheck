import type { StoreDeclaration } from "../types.js";
import { parseCsv } from "../util/csv.js";
import { appleDataType } from "./apple-types.js";
import { playDataType } from "./play-types.js";

export type ParseResult = { ok: true; declaration: StoreDeclaration; warnings: string[] } | { ok: false; error: string };

const TRUE = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "true";
const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Google Play Console → App content → Data safety → "Export to CSV".
 * Header: Question ID (machine readable), Response ID (machine readable), Response value,
 * Answer requirement, Human-friendly question label. One row per possible answer.
 * A data type is declared when its PSL_DATA_TYPES_* row has Response value TRUE.
 * Format: https://support.google.com/googleplay/android-developer/answer/10787469
 */
export function parseDataSafetyCsv(text: string, file?: string): ParseResult {
  if (text.length > 2_000_000) return { ok: false, error: "That file is larger than 2 MB. A Data safety export is usually under 200 KB." };
  let rows: string[][];
  try {
    rows = parseCsv(text);
  } catch (e) {
    return { ok: false, error: `That file isn't valid CSV (${(e as Error).message}).` };
  }
  const header = (rows[0] ?? []).map(norm);
  const qCol = header.findIndex((h) => h.startsWith("question id"));
  const rCol = header.findIndex((h) => h.startsWith("response id") || h === "response (machine readable)");
  const vCol = header.findIndex((h) => h.startsWith("response value"));
  if (qCol < 0 || rCol < 0 || vCol < 0)
    return {
      ok: false,
      error: "This doesn't look like a Data safety export. In Play Console open App content → Data safety, choose Export to CSV, and upload that file unchanged.",
    };

  const warnings: string[] = [];
  let collectsFlag: boolean | undefined;
  const types: string[] = [];
  const shared: string[] = [];
  const unknown: string[] = [];
  let pslRows = 0;
  for (const r of rows.slice(1)) {
    const q = (r[qCol] ?? "").trim();
    const resp = (r[rCol] ?? "").trim();
    const val = r[vCol];
    if (q.startsWith("PSL_") || q.startsWith("DATA_USAGE_")) pslRows++;
    if (q === "PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA") {
      if ((val ?? "").trim() !== "") collectsFlag = TRUE(val);
    } else if (q.startsWith("PSL_DATA_TYPES_") && TRUE(val)) {
      if (!/^PSL_[A-Z0-9_]+$/.test(resp)) continue;
      if (!playDataType(resp)) unknown.push(resp);
      if (!types.includes(resp)) types.push(resp);
    } else if (q.startsWith("PSL_DATA_USAGE_RESPONSES:") && q.endsWith(":PSL_DATA_USAGE_COLLECTION_AND_SHARING")) {
      const t = q.split(":")[1] ?? "";
      if (resp === "PSL_DATA_USAGE_ONLY_SHARED" && TRUE(val) && !shared.includes(t)) shared.push(t);
    }
  }
  if (pslRows === 0) return { ok: false, error: "The file has the right columns but no Data safety answers. Export it again from Play Console." };
  if (collectsFlag === undefined)
    warnings.push("The export doesn't answer \"Does your app collect or share any of the required user data types?\", so we went by the data types ticked.");
  if (collectsFlag === false && types.length)
    warnings.push("The form says the app collects no data but also ticks data types. Play Console won't accept that; we compared using the ticked types.");
  if (collectsFlag === true && !types.length) warnings.push("The form says the app collects data but no data types are ticked yet.");
  if (unknown.length) warnings.push(`Unrecognised data types kept as-is: ${unknown.join(", ")}.`);
  if (types.length > 80) return { ok: false, error: "Too many data types in this file." };

  return {
    ok: true,
    declaration: {
      source: "csv",
      collectsData: types.length > 0 || collectsFlag === true,
      dataTypes: types,
      shared: shared.filter((t) => types.includes(t)),
      file,
    },
    warnings,
  };
}

/** fastlane's download_app_privacy_details_from_app_store uses SCREAMING_SNAKE category ids. */
const FASTLANE_ALIASES: Record<string, string> = {
  PAYMENT_INFORMATION: "PaymentInfo",
  CREDIT_INFORMATION: "CreditInfo",
  OTHER_CONTACT_INFO: "OtherUserContactInfo",
  AUDIO: "AudioData",
  OTHER_DATA: "OtherDataTypes",
};

/**
 * An App Store privacy label written down as JSON (there is no Apple API to read it).
 * Accepts either ShipCheck's shape:
 *   { "collectsData": true, "dataTypes": ["DeviceID", "Crash Data", "NSPrivacyCollectedDataTypeEmailAddress"] }
 * or the array fastlane's download_app_privacy_details_from_app_store writes:
 *   [{ "category": "DEVICE_ID", "purposes": [...], "data_protections": [...] }, ...]
 */
export function parseAppPrivacy(input: unknown, file?: string): ParseResult {
  let raw = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ok: false, error: "That file isn't valid JSON." };
    }
  }
  let names: unknown[] = [];
  let collectsFlag: boolean | undefined;
  if (Array.isArray(raw)) {
    for (const e of raw) {
      const entry = e as { category?: unknown; data_protections?: unknown };
      const protections = Array.isArray(entry?.data_protections) ? entry.data_protections : [];
      if (protections.includes("DATA_NOT_COLLECTED")) collectsFlag = false;
      else if (entry?.category) names.push(entry.category);
    }
  } else if (raw && typeof raw === "object") {
    const o = raw as { collectsData?: unknown; dataTypes?: unknown };
    if (o.dataTypes !== undefined && !Array.isArray(o.dataTypes)) return { ok: false, error: "\"dataTypes\" must be a list." };
    names = (o.dataTypes as unknown[]) ?? [];
    if (typeof o.collectsData === "boolean") collectsFlag = o.collectsData;
  } else {
    return { ok: false, error: "Expected an object with \"dataTypes\", or fastlane's app privacy details list." };
  }
  if (names.length > 80) return { ok: false, error: "Too many data types." };

  const types: string[] = [];
  const unknown: string[] = [];
  for (const n of names) {
    const s = typeof n === "string" ? n : "";
    const t = appleDataType(FASTLANE_ALIASES[s] ?? s.replace(/_/g, ""));
    if (!t) unknown.push(String(n));
    else if (!types.includes(t.key)) types.push(t.key);
  }
  if (unknown.length) return { ok: false, error: `Unknown App Store data types: ${unknown.slice(0, 5).join(", ")}. Use the names shown in App Store Connect, e.g. "Device ID".` };
  const warnings: string[] = [];
  if (collectsFlag === false && types.length) warnings.push("The label says Data Not Collected but also lists data types; we compared using the listed types.");
  return { ok: true, declaration: { source: "file", collectsData: types.length > 0 || collectsFlag === true, dataTypes: types, file }, warnings };
}
