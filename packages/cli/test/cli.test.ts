import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const CLI = join(__dirname, "..", "dist", "index.js");
const FIX = join(__dirname, "..", "..", "..", "fixtures");
const run = (...args: string[]) => spawnSync("node", [CLI, ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });

describe("shipcheck CLI", () => {
  it("exits 1 when blockers exist and 0 when clean", () => {
    expect(run(join(FIX, "ios-fail")).status).toBe(1);
    expect(run(join(FIX, "ios-pass")).status).toBe(0);
    expect(run(join(FIX, "android-pass")).status).toBe(0);
  });

  it("--fail-on never always exits 0; --fail-on warning is stricter", () => {
    expect(run(join(FIX, "ios-fail"), "--fail-on", "never").status).toBe(0);
    expect(run(join(FIX, "flutter-app"), "--fail-on", "warning").status).toBe(1);
    expect(run(join(FIX, "flutter-app")).status).toBe(0);
  });

  it("emits valid JSON and SARIF", () => {
    const json = JSON.parse(run(join(FIX, "android-fail"), "-f", "json").stdout);
    expect(json.summary.verdict).toBe("RED");
    const sarif = JSON.parse(run(join(FIX, "ios-fail"), "-f", "sarif").stdout);
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0].results.length).toBeGreaterThan(0);
    expect(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri).toBeTruthy();
  });

  it("markdown carries the PR-comment marker", () => {
    expect(run(join(FIX, "ios-fail"), "-f", "markdown").stdout).toContain("<!-- shipcheck-report -->");
  });

  it("exits 2 with a clear message on bad input", () => {
    const r = run(join(FIX, "does-not-exist"));
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("Path not found");
    expect(run("--format", "pdf").status).toBe(2);
  });
});
