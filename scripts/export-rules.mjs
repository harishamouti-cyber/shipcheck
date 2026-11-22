// Writes rules-db/rules.json from the built-in rules (seed for the Supabase `rules` table).
import { writeFileSync } from "node:fs";
import { BUILTIN_RULES } from "../packages/core/dist/index.js";
const rows = BUILTIN_RULES.map(({ check, ...r }) => ({ ...r, times_seen: 0, enabled: true }));
writeFileSync(new URL("../rules-db/rules.json", import.meta.url), JSON.stringify(rows, null, 2) + "\n");
console.log(`Exported ${rows.length} rules → rules-db/rules.json`);
