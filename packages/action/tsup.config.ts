import { defineConfig } from "tsup";

// GitHub runs dist/index.js directly from the repo, so bundle every dependency into one file.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  platform: "node",
  clean: true,
  splitting: false,
  noExternal: [/.*/],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
