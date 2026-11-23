import type { CodeUsage, Evidence, MacFacts, Signal } from "../types.js";
import type { TextSource } from "./app-code.js";
import { isCommentLine, lineOf } from "../util/fs.js";
import {
  AUTO_UPDATERS,
  CODE_EXECUTION,
  INSTALL_OUTSIDE,
  LOGIN_APIS,
  LOGIN_CONSENT,
  MAC_RESOURCES,
  PROCESS_API,
  PROCESS_BINARY,
  SHELL_BINARY,
  SHELL_PATHS,
} from "../knowledge/mac.js";

export type MacCodeSignals = Pick<MacFacts, "installOutsideContainer" | "codeExecution" | "autoUpdaters" | "loginItems" | "loginConsent" | "resourceUse">;

export function emptyMacSignals(): MacCodeSignals {
  return { installOutsideContainer: [], codeExecution: [], autoUpdaters: [], loginItems: [], loginConsent: [], resourceUse: [] };
}

function firstHit(src: TextSource, res: RegExp[]): Evidence | undefined {
  for (const re of res) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    let m: RegExpExecArray | null;
    let guard = 0;
    while ((m = g.exec(src.text)) && guard++ < 50) {
      if (src.code && src.lines && isCommentLine(src.text, m.index)) continue;
      const detail = m[0].replace(/\s+/g, " ").trim().slice(0, 80);
      return src.lines ? { file: src.file, line: lineOf(src.text, m.index), detail } : { file: src.file, detail };
    }
  }
  return undefined;
}

const push = <T extends { evidence: Evidence }>(list: T[], item: T, key: (t: T) => string, max = 3) => {
  if (list.filter((x) => key(x) === key(item)).length < max) list.push(item);
};

/**
 * Search app source (Swift / Obj-C, with line numbers) or text pulled out of a built binary
 * for the behaviours the MAC-* rules care about. `binary` switches to plain string matching.
 */
export function scanMacText(sources: TextSource[], into: MacCodeSignals = emptyMacSignals(), opts: { binary?: boolean } = {}): MacCodeSignals {
  const origin: CodeUsage["origin"] = opts.binary ? "binary" : "code";
  const via: Signal["via"] = opts.binary ? "binary" : "code";
  const strHit = (src: TextSource, needles: string[]): Evidence | undefined => {
    for (const n of needles) if (src.text.includes(n)) return { file: src.file, detail: `binary references ${n.replace(/^_/, "")}` };
    return undefined;
  };
  const hit = (src: TextSource, code: RegExp[], binary: string[]) => (opts.binary ? strHit(src, binary) : src.code ? firstHit(src, code) : undefined);

  for (const src of sources) {
    for (const p of INSTALL_OUTSIDE) {
      const e = hit(src, p.code, p.binary);
      if (e) push(into.installOutsideContainer, { key: p.id, symbol: p.name, origin, evidence: e }, (x) => x.key, 2);
    }
    for (const p of CODE_EXECUTION) {
      const e = hit(src, p.code, p.binary);
      if (e) push(into.codeExecution, { key: p.id, symbol: p.name, origin, evidence: e }, (x) => x.key, 2);
    }
    // A shell or interpreter only counts when the same file (or binary) also starts processes.
    if (opts.binary ? strHit(src, PROCESS_BINARY) : src.code && PROCESS_API.test(src.text)) {
      const e = opts.binary ? strHit(src, SHELL_BINARY) : firstHit(src, [SHELL_PATHS]);
      if (e) push(into.codeExecution, { key: "shell", symbol: "runs a shell or script interpreter", origin, evidence: e }, (x) => x.key, 2);
    }
    for (const u of AUTO_UPDATERS) {
      const e = hit(src, u.code, u.binary);
      if (e) push(into.autoUpdaters, { id: u.id, name: u.name, evidence: e, via }, (x) => x.id, 2);
    }
    for (const l of LOGIN_APIS) {
      const e = hit(src, l.code, l.binary);
      if (e) push(into.loginItems, { id: l.id, name: l.name, evidence: e, via }, (x) => x.id, 2);
    }
    const consent = firstHit({ ...src, code: false }, [LOGIN_CONSENT]);
    if (consent) push(into.loginConsent, { id: "toggle", name: "launch-at-login setting", evidence: consent, via }, (x) => x.id, 3);
    for (const r of MAC_RESOURCES) {
      if (!r.code && !r.binary) continue;
      const e = hit(src, r.code ?? [], r.binary ?? []);
      if (e) push(into.resourceUse, { key: r.id, symbol: e.detail ?? r.label, origin, evidence: e }, (x) => x.key, 3);
    }
  }
  return into;
}
