// Builds the in-browser scanner: one self-contained Web Worker script with Node built-ins
// (fs, zlib, path) swapped for browser shims and Buffer injected. Output: dist/browser/okayed-scanner.js
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const shim = (f) => fileURLToPath(new URL(`./src/browser/shims/${f}`, import.meta.url));
const map = { fs: "fs.ts", zlib: "zlib.ts", path: "path.ts" };

await build({
  entryPoints: [fileURLToPath(new URL("./src/browser/worker.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("./dist/browser/okayed-scanner.js", import.meta.url)),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  inject: [shim("buffer-global.ts")],
  define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
  plugins: [
    {
      name: "okayed-browser-shims",
      setup(b) {
        b.onResolve({ filter: /^(node:)?(fs|zlib|path)$/ }, (args) => ({ path: shim(map[args.path.replace(/^node:/, "")]) }));
      },
    },
  ],
  logLevel: "warning",
});
