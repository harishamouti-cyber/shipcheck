import type { Evidence, Signal } from "../types.js";
import { isCommentLine, lineOf } from "../util/fs.js";

/**
 * Secret keys that must never be inside an app anyone can download. Only formats that are unmistakable
 * and always private: publishable keys (Stripe pk_, Google AIza, Firebase, Supabase anon) are fine in apps.
 */
export const SECRET_FORMATS: { id: string; name: string; re: RegExp; check?: (m: string) => boolean }[] = [
  { id: "stripe", name: "Stripe secret key", re: /\b[sr]k_live_[0-9A-Za-z]{20,}/ },
  { id: "openai", name: "OpenAI API key", re: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,}|\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/ },
  { id: "anthropic", name: "Anthropic API key", re: /\bsk-ant-(?:api|admin)\d\d-[A-Za-z0-9_-]{60,}/ },
  { id: "aws", name: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/, check: (m) => !/EXAMPLE$/.test(m) },
  { id: "github", name: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}/ },
  { id: "slack", name: "Slack token", re: /\bxox[abp]-\d{8,}-[A-Za-z0-9-]{20,}/ },
  { id: "sendgrid", name: "SendGrid API key", re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/ },
  { id: "private-key", name: "private key", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----(?:\\n|\s)+[A-Za-z0-9+/=]{48,}/ },
  { id: "supabase", name: "Supabase service_role key", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, check: isServiceRole },
];

function isServiceRole(jwt: string): boolean {
  try {
    const p = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as { role?: string; iss?: string };
    return p.role === "service_role";
  } catch {
    return false;
  }
}

const NOT_APP = /(?:^|\/)(?:[^/]*tests?|__mocks__|mocks?|fixtures?|examples?|samples?|docs?)\//i;

/** Secrets in the app's text. The value itself never leaves this function: evidence shows its first characters only. */
export function findSecrets(sources: { file: string; text: string; lines: boolean; code: boolean }[], binary: boolean): Signal[] {
  const out: Signal[] = [];
  for (const f of SECRET_FORMATS) {
    let n = 0;
    for (const src of sources) {
      if (n >= 3) break;
      if (!binary && NOT_APP.test(src.file)) continue;
      const g = new RegExp(f.re.source, "g");
      let m: RegExpExecArray | null;
      let guard = 0;
      while ((m = g.exec(src.text)) && guard++ < 200) {
        if (f.check && !f.check(m[0])) continue;
        if (src.code && src.lines && isCommentLine(src.text, m.index)) continue;
        const shown = f.id === "private-key" ? "-----BEGIN … PRIVATE KEY-----" : `${m[0].slice(0, f.id === "supabase" ? 4 : 8)}… (hidden)`;
        const evidence: Evidence = src.lines ? { file: src.file, line: lineOf(src.text, m.index), detail: shown } : { file: src.file, detail: shown };
        out.push({ id: f.id, name: f.name, evidence, via: binary ? "binary" : "code" });
        n++;
        break;
      }
    }
  }
  return out;
}
