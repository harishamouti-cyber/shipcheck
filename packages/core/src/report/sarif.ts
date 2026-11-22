import type { ScanReport } from "../types.js";

const LEVEL = { blocker: "error", warning: "warning", info: "note" } as const;

/** SARIF 2.1.0 for GitHub code scanning. */
export function toSarif(reports: ScanReport[]): object {
  const rules = new Map<string, ScanReport["findings"][number]["rule"]>();
  for (const r of reports) for (const f of r.findings) rules.set(f.ruleId, f.rule);
  const results = reports.flatMap((r) =>
    r.findings.map((f) => {
      const e = f.evidence.find((x) => x.file) ?? f.evidence[0];
      const isArchive = r.facts.inputKind === "ipa" || r.facts.inputKind === "apk";
      return {
        ruleId: f.ruleId,
        level: LEVEL[f.severity],
        message: { text: f.message },
        properties: { confidence: f.confidence, platform: r.facts.platform },
        locations: e?.file && !isArchive
          ? [{ physicalLocation: { artifactLocation: { uri: e.file }, ...(e.line ? { region: { startLine: e.line } } : {}) } }]
          : [],
      };
    }),
  );
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: {
        driver: {
          name: "ShipCheck",
          version: reports[0]?.tool.version ?? "0.0.0",
          informationUri: "https://github.com/shipcheck/shipcheck",
          rules: [...rules.values()].map((r) => ({
            id: r.id,
            name: r.id.replace(/-/g, ""),
            shortDescription: { text: r.title },
            fullDescription: { text: `${r.title} (${r.guideline})` },
            help: { text: r.fix, markdown: `${r.fix}\n\n[Official documentation](${r.sourceUrl})` },
            helpUri: r.sourceUrl,
            defaultConfiguration: { level: LEVEL[r.severity] },
            properties: { tags: [r.platform, r.guideline] },
          })),
        },
      },
      results,
    }],
  };
}
