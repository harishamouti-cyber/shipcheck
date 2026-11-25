import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { buildProtoXml, buildZip } from "../../core/test/builders";

const CLI = join(__dirname, "..", "dist", "index.js");
const FIX = join(__dirname, "..", "..", "..", "fixtures");
const run = (...args: string[]) => spawnSync("node", [CLI, ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });

describe("okayed CLI", () => {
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
    expect(run(join(FIX, "ios-fail"), "-f", "markdown").stdout).toContain("<!-- okayed-report -->");
  });

  it("exits 2 with a clear message on bad input", () => {
    const r = run(join(FIX, "does-not-exist"));
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("Path not found");
    expect(run("--format", "pdf").status).toBe(2);
  });

  it("scans an .aab and lists the new rules", () => {
    const aab = join(mkdtempSync(join(tmpdir(), "okayed-cli-")), "app-release.aab");
    writeFileSync(aab, buildZip([
      {
        name: "base/manifest/AndroidManifest.xml",
        data: buildProtoXml({ tag: "manifest", attrs: { package: "com.example.cli", versionName: "1.0" }, children: [{ tag: "uses-sdk", attrs: { targetSdkVersion: 36 } }, { tag: "application" }] }),
      },
      { name: "base/dex/classes.dex", data: Buffer.from("dex\n035\0\0https://api.openai.com/v1/chat/completions\0", "latin1") },
    ]));
    const res = run(aab);
    expect(res.status).toBe(0); // AND-AI-001 is a warning
    expect(res.stdout).toContain("AND-AI-001");
    expect(res.stdout).toContain("com.example.cli");
    const rules = run("--rules").stdout;
    for (const id of ["IOS-PERM-003", "IOS-PRIV-004", "IOS-ACCT-001", "IOS-LOGIN-001", "IOS-AI-001", "AND-PERM-002", "AND-AI-001"]) expect(rules).toContain(id);
  });

  it("scans macOS projects in both distribution modes", () => {
    const fail = run(join(FIX, "macos-fail"), "-f", "json");
    expect(fail.status).toBe(1);
    const report = JSON.parse(fail.stdout);
    expect(report.facts).toMatchObject({ platform: "macos", distribution: "app-store" });
    expect(report.findings.map((f: { ruleId: string }) => f.ruleId)).toContain("MAC-UPD-001");
    const direct = JSON.parse(run(join(FIX, "macos-fail"), "--outside-store", "-f", "json").stdout);
    expect(direct.facts.distribution).toBe("direct");
    expect(direct.findings.map((f: { ruleId: string }) => f.ruleId)).toContain("MAC-DIST-001");
    expect(run(join(FIX, "macos-pass"), "--distribution", "direct").status).toBe(0);
    expect(run(join(FIX, "macos-pass"), "--distribution", "nope").stderr).toMatch(/Unknown --distribution/);
    expect(run(join(FIX, "macos-pass"), "-p", "macos").status).toBe(0);
    expect(run("--rules").stdout).toMatch(/MAC-SBX-001/);
  });

  it("fix: previews by default, writes with --write, then the privacy blockers are gone", () => {
    const dir = mkdtempSync(join(tmpdir(), "sc-fix-"));
    cpSync(join(FIX, "ios-fail"), dir, { recursive: true });
    const preview = run("fix", dir);
    expect(preview.stdout).toMatch(/Can fix \(run again with --write\)/);
    expect(preview.stdout).toMatch(/Needs you:[\s\S]*IOS-PERM-001/);
    expect(preview.status).toBe(1); // blockers still need a person
    expect(existsSync(join(dir, "Demo", "PrivacyInfo.xcprivacy"))).toBe(false);
    run("fix", dir, "--write");
    expect(existsSync(join(dir, "Demo", "PrivacyInfo.xcprivacy"))).toBe(true);
    const ids = JSON.parse(run(dir, "-f", "json").stdout).findings.map((f: { ruleId: string }) => f.ruleId);
    expect(ids).not.toContain("IOS-PRIV-002");
  });

  it("init writes a workflow with a matrix for multi-platform repos, and won't overwrite without --force", () => {
    const dir = mkdtempSync(join(tmpdir(), "sc-init-"));
    cpSync(join(FIX, "flutter-app"), dir, { recursive: true });
    expect(run("init", dir).status).toBe(0);
    const yml = readFileSync(join(dir, ".github", "workflows", "okayed.yml"), "utf8");
    expect(yml).toMatch(/platform: \[ios, android\]/);
    expect(yml).toContain("uses: useokayed/action@v1");
    expect(run("init", dir).stderr).toMatch(/already exists/);
    expect(run("init", dir, "--force").status).toBe(0);
    const mac = mkdtempSync(join(tmpdir(), "sc-init-"));
    cpSync(join(FIX, "macos-pass"), mac, { recursive: true });
    run("init", mac, "--outside-store");
    expect(readFileSync(join(mac, ".github", "workflows", "okayed.yml"), "utf8")).toMatch(/distribution: direct/);
  });

  it("privacy, notes, deadlines and baseline commands", () => {
    expect(run("privacy", join(FIX, "ios-declared-fail")).stdout).toMatch(/Privacy form draft: App Privacy/);
    expect(run("notes", join(FIX, "ios-social-ai-fail")).stdout).toMatch(/App Review notes draft/);
    expect(run("deadlines", join(FIX, "android-fail")).stdout).toMatch(/OVERDUE.*Target Android/);
    const dir = mkdtempSync(join(tmpdir(), "sc-base-"));
    cpSync(join(FIX, "ios-fail"), dir, { recursive: true });
    expect(run("baseline", dir).stderr).toMatch(/--reason/);
    expect(run("baseline", dir, "--reason", "known").stdout).toMatch(/Accepted \d+ findings? of/);
    const r = run(dir);
    expect(r.status).toBe(0); // everything accepted: CI passes, but it says so
    expect(r.stdout).toMatch(/Accepted in \.okayed\/baseline\.json/);
    expect(run(dir, "--no-baseline").status).toBe(1);
  });
});
