// Copies the in-browser scanner (built by packages/core) into public/ so the dashboard can load it as a Web Worker.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../../packages/core/dist/browser/okayed-scanner.js", import.meta.url));
const to = fileURLToPath(new URL("../public/okayed-scanner.js", import.meta.url));
if (!existsSync(from)) {
  console.error("okayed-scanner.js not found: build @okayed/core first (pnpm build).");
  process.exit(1);
}
mkdirSync(fileURLToPath(new URL("../public/", import.meta.url)), { recursive: true });
copyFileSync(from, to);
