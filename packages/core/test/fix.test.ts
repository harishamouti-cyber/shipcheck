import { describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyFixes, parseInput, planFixes, runRules } from "../src/index.js";

const FIX = join(__dirname, "..", "..", "..", "fixtures");
const NOW = new Date("2026-11-23T00:00:00Z");
const copy = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), "shipcheck-fix-"));
  cpSync(join(FIX, name), dir, { recursive: true });
  return dir;
};
const scan = (dir: string) => parseInput(dir).map((f) => ({ facts: f, report: runRules(f, { now: NOW }) }));

/** A classic (non-synchronized) Xcode project with groups and a Resources phase, as Xcode writes them. */
const PBX = `// !$*UTF8*$!
{
	archiveVersion = 1;
	objectVersion = 56;
	objects = {

/* Begin PBXBuildFile section */
		AA0000000000000000000001 /* App.swift in Sources */ = {isa = PBXBuildFile; fileRef = AA0000000000000000000002 /* App.swift */; };
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
		AA0000000000000000000002 /* App.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = App.swift; sourceTree = "<group>"; };
		AA0000000000000000000003 /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };
/* End PBXFileReference section */

/* Begin PBXGroup section */
		AA0000000000000000000004 /* Demo */ = {
			isa = PBXGroup;
			children = (
				AA0000000000000000000002 /* App.swift */,
				AA0000000000000000000003 /* Info.plist */,
			);
			path = Demo;
			sourceTree = "<group>";
		};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		AA0000000000000000000005 /* Demo */ = {
			isa = PBXNativeTarget;
			buildConfigurationList = AA0000000000000000000009 /* Build configuration list for PBXNativeTarget "Demo" */;
			buildPhases = (
				AA0000000000000000000006 /* Sources */,
				AA0000000000000000000007 /* Resources */,
			);
			name = Demo;
			productType = "com.apple.product-type.application";
		};
/* End PBXNativeTarget section */

/* Begin PBXResourcesBuildPhase section */
		AA0000000000000000000007 /* Resources */ = {
			isa = PBXResourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
			);
			runOnlyForDeploymentPostprocessing = 0;
		};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
		AA0000000000000000000006 /* Sources */ = {
			isa = PBXSourcesBuildPhase;
			files = (
				AA0000000000000000000001 /* App.swift in Sources */,
			);
		};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		AA0000000000000000000008 /* Release */ = {
			isa = XCBuildConfiguration;
			buildSettings = {
				INFOPLIST_FILE = Demo/Info.plist;
				MARKETING_VERSION = 0.9;
				PRODUCT_BUNDLE_IDENTIFIER = com.example.broken;
			};
			name = Release;
		};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		AA0000000000000000000009 /* Build configuration list for PBXNativeTarget "Demo" */ = {
			isa = XCConfigurationList;
			buildConfigurations = (
				AA0000000000000000000008 /* Release */,
			);
		};
/* End XCConfigurationList section */
	};
}
`;

describe("shipcheck fix", () => {
  it("creates the privacy manifest with the used required-reason categories and adds it to the Xcode target", () => {
    const dir = copy("ios-fail");
    writeFileSync(join(dir, "Demo.xcodeproj", "project.pbxproj"), PBX);
    const { facts, report } = scan(dir)[0]!;
    expect(report.findings.map((f) => f.ruleId)).toEqual(expect.arrayContaining(["IOS-PRIV-001", "IOS-PRIV-002"]));
    const plan = planFixes(facts, report);
    expect(plan.actions.map((a) => `${a.kind}:${a.file}`)).toEqual(["create:Demo/PrivacyInfo.xcprivacy", "edit:Demo.xcodeproj/project.pbxproj"]);
    const manifest = plan.actions[0]!;
    expect(manifest.content).toContain("NSPrivacyAccessedAPICategoryUserDefaults");
    expect(manifest.content).toContain("CA92.1");
    expect(manifest.notes.join("\n")).toMatch(/CA92\.1[\s\S]*pick another/);
    // Everything else is left for the developer, with the rule's fix text.
    expect(plan.manual.some((m) => m.ruleId === "IOS-PERM-001")).toBe(true);
    expect(plan.manual.some((m) => m.ruleId === "IOS-PRIV-002" || m.ruleId === "IOS-PRIV-001")).toBe(false);

    applyFixes(dir, plan.actions);
    const pbx = readFileSync(join(dir, "Demo.xcodeproj", "project.pbxproj"), "utf8");
    expect(pbx.match(/PrivacyInfo\.xcprivacy in Resources/g)).toHaveLength(2); // the build file and the phase entry
    const after = scan(dir)[0]!.report.findings.map((f) => f.ruleId);
    expect(after).not.toContain("IOS-PRIV-001");
    expect(after).not.toContain("IOS-PRIV-002");
    rmSync(dir, { recursive: true, force: true });
  });

  it("says how to add the file by hand when the project file isn't one it can edit safely", () => {
    const dir = copy("ios-fail"); // hand-written project.pbxproj without groups
    const { facts, report } = scan(dir)[0]!;
    const plan = planFixes(facts, report);
    expect(plan.actions).toHaveLength(1);
    expect(plan.actions[0]!.notes.join("\n")).toMatch(/Add PrivacyInfo\.xcprivacy to your app target in Xcode/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("adds missing foreground-service permissions to AndroidManifest.xml", () => {
    const dir = copy("android-fail");
    const { facts, report } = scan(dir)[0]!;
    const plan = planFixes(facts, report);
    const a = plan.actions.find((x) => x.ruleId === "AND-FGS-001")!;
    expect(a.content).toContain('<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />');
    applyFixes(dir, plan.actions);
    const fgs = scan(dir)[0]!.report.findings.filter((f) => f.ruleId === "AND-FGS-001").map((f) => f.message).join("\n");
    expect(fgs).not.toMatch(/FOREGROUND_SERVICE_MEDIA_PLAYBACK is not declared/);
    expect(fgs).toMatch(/SyncService/); // a missing service type stays manual
    rmSync(dir, { recursive: true, force: true });
  });

  it("does nothing on a clean project", () => {
    const { facts, report } = scan(join(FIX, "ios-pass"))[0]!;
    expect(planFixes(facts, report)).toEqual({ actions: [], manual: [] });
  });
});
