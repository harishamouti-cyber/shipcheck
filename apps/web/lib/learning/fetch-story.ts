import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";

/**
 * Fetch a public rejection story for the admin importer, safely:
 *  - https only, default port, no credentials, no IP literals or internal host names
 *  - every resolved address must be public (no loopback, private, link-local, metadata, …),
 *    and the connection is pinned to the address we checked (no DNS rebinding)
 *  - redirects are followed by hand (max 3), each one checked the same way
 *  - robots.txt is honoured, and sites whose terms forbid automated reading are never fetched
 *  - 8 s timeout, 2 MB cap, text content types only
 * Only text comes back; the importer stores our own paraphrase plus the link, never this text.
 */

export const USER_AGENT = "ShipCheckStoryImporter/1.0";
const ROBOTS_TOKEN = "shipcheckstoryimporter";
export const MAX_URL_LENGTH = 2000;
export const MAX_BYTES = 2_000_000;
export const MAX_TEXT_CHARS = 20_000;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

export class StoryFetchError extends Error {
  constructor(
    message: string,
    /** blocked: never allowed; manual: the admin should paste the text instead; failed: try again later. */
    readonly code: "blocked" | "manual" | "failed",
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- address checks

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  // IPv4-mapped addresses (::ffff:0:0/96) are unwrapped and judged as IPv4 below.
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, bits, "ipv6");

/** Expand an IPv6 address to 8 groups of 16 bits (handles "::" and a dotted IPv4 tail). */
function ipv6Groups(address: string): number[] {
  let a = address.toLowerCase().replace(/%.*$/, "");
  const v4 = a.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const [b0, b1, b2, b3] = v4[1]!.split(".").map(Number) as [number, number, number, number];
    a = a.slice(0, -v4[1]!.length) + `${((b0 << 8) | b1).toString(16)}:${((b2 << 8) | b3).toString(16)}`;
  }
  const [head, tail] = a.includes("::") ? a.split("::") : [a, undefined];
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail ? tail.split(":") : [];
  const fill = tail !== undefined ? Array(8 - h.length - t.length).fill("0") : [];
  return [...h, ...fill, ...t].map((g) => parseInt(g, 16));
}

/** True for any address a server-side fetch must never reach (private, loopback, link-local, reserved…). */
export function isPrivateAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 0) return true; // not an IP at all: refuse
  if (v === 4) return blocked.check(address, "ipv4");
  const g = ipv6Groups(address);
  // IPv4-mapped (::ffff:a.b.c.d): judge the embedded IPv4 address.
  if (g.length === 8 && g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return isPrivateAddress(`${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`);
  }
  return blocked.check(address, "ipv6");
}

/** Check a URL's shape before any network access. Returns the normalised URL (no fragment). */
export function checkUrl(raw: string): URL {
  const text = raw.trim();
  if (!text || text.length > MAX_URL_LENGTH) throw new StoryFetchError("Paste a link to the story (up to 2,000 characters).", "blocked");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new StoryFetchError("That isn't a valid link.", "blocked");
  }
  if (url.protocol !== "https:") throw new StoryFetchError("Only https:// links can be imported.", "blocked");
  if (url.username || url.password) throw new StoryFetchError("Links with a user name or password can't be imported.", "blocked");
  if (url.port && url.port !== "443") throw new StoryFetchError("Links to a non-standard port can't be imported.", "blocked");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isIP(host.replace(/^\[|\]$/g, "")) !== 0) throw new StoryFetchError("Use the site's name, not an IP address.", "blocked");
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/.test(host)) {
    throw new StoryFetchError("That address points at an internal network, so it can't be imported.", "blocked");
  }
  url.hash = "";
  return url;
}

// ---------------------------------------------------------------- site policies

/** Sites whose terms don't allow automated reading: the admin pastes the text instead. */
const MANUAL_ONLY: { match: RegExp; site: string }[] = [
  { match: /(^|\.)reddit\.com$|(^|\.)redd\.it$/, site: "Reddit" },
  { match: /(^|\.)(x|twitter)\.com$/, site: "X (Twitter)" },
  { match: /(^|\.)facebook\.com$|(^|\.)linkedin\.com$/, site: "This site" },
];

export function manualOnlySite(url: URL): string | null {
  return MANUAL_ONLY.find((m) => m.match.test(url.hostname.toLowerCase()))?.site ?? null;
}

/** GitHub issues are read through GitHub's public REST API, which is meant for programs. */
export function githubIssueApi(url: URL): { issue: string; comments: string } | null {
  if (url.hostname.toLowerCase() !== "github.com") return null;
  const m = url.pathname.match(/^\/([\w.-]+)\/([\w.-]+)\/(?:issues|pull)\/(\d{1,9})\/?$/);
  if (!m) return null;
  const base = `https://api.github.com/repos/${m[1]}/${m[2]}/issues/${m[3]}`;
  return { issue: base, comments: `${base}/comments?per_page=15` };
}

// ---------------------------------------------------------------- robots.txt

/** robots.txt path pattern: prefix match, `*` matches anything, a trailing `$` anchors the end. */
function robotsPattern(p: string): RegExp {
  const anchored = p.endsWith("$");
  const body = (anchored ? p.slice(0, -1) : p)
    .split("*")
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** Is `path` allowed for our user agent by this robots.txt? (Longest match wins; Allow wins ties.) */
export function robotsAllows(robots: string, path: string, agentToken = ROBOTS_TOKEN): boolean {
  type Group = { agents: string[]; rules: { allow: boolean; pattern: string }[] };
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const field = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((field === "allow" || field === "disallow") && current) {
      lastWasAgent = false;
      if (value) current.rules.push({ allow: field === "allow", pattern: value });
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agentToken.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  let best: { allow: boolean; len: number } | null = null;
  for (const r of rules) {
    if (robotsPattern(r.pattern).test(path)) {
      const len = r.pattern.length;
      if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
    }
  }
  return best ? best.allow : true;
}

// ---------------------------------------------------------------- HTML to text

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Readable text from an HTML page: the article/main content when present, without scripts or chrome. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  let body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|nav|header|footer|form|aside)\b[\s\S]*?<\/\1>/gi, " ");
  const main = body.match(/<article\b[\s\S]*<\/article>/i)?.[0] ?? body.match(/<main\b[\s\S]*<\/main>/i)?.[0];
  if (main) body = main;
  const text = decodeEntities(
    body
      .replace(/<(br|hr)\b[^>]*>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|pre|section|article)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text: text.slice(0, MAX_TEXT_CHARS) };
}

// ---------------------------------------------------------------- transport

export type Resolved = { address: string; family: 4 | 6 };
export type TransportResponse = { status: number; headers: Record<string, string>; body: string };
export type FetchDeps = {
  /** DNS resolution (all addresses). */
  lookup?: (hostname: string) => Promise<Resolved[]>;
  /** One https GET, connecting only to `pinned`. */
  transport?: (url: URL, pinned: Resolved, accept: string) => Promise<TransportResponse>;
};

const defaultLookup = async (hostname: string): Promise<Resolved[]> =>
  (await dnsLookup(hostname, { all: true, verbatim: true })).map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));

const defaultTransport = (url: URL, pinned: Resolved, accept: string): Promise<TransportResponse> =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: "GET",
        headers: { "user-agent": USER_AGENT, accept, "accept-encoding": "identity" },
        timeout: TIMEOUT_MS,
        // Connect only to the address we already checked, whatever DNS says now.
        lookup: ((_host: string, opts: { all?: boolean }, cb: (...args: unknown[]) => void) =>
          opts?.all ? cb(null, [{ address: pinned.address, family: pinned.family }]) : cb(null, pinned.address, pinned.family)) as never,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_BYTES) {
            req.destroy(new StoryFetchError("That page is too large to import (over 2 MB).", "failed"));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
          resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(chunks).toString("utf8") });
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new StoryFetchError("The site took too long to answer.", "failed")));
    req.on("error", (e) => reject(e instanceof StoryFetchError ? e : new StoryFetchError("Couldn't reach that site.", "failed")));
    req.end();
  });

async function resolvePublic(url: URL, deps: FetchDeps): Promise<Resolved> {
  let addrs: Resolved[];
  try {
    addrs = await (deps.lookup ?? defaultLookup)(url.hostname);
  } catch {
    throw new StoryFetchError("That site's name doesn't resolve.", "failed");
  }
  if (!addrs.length) throw new StoryFetchError("That site's name doesn't resolve.", "failed");
  // Every address must be public: a name that also points inside our network is refused outright.
  if (addrs.some((a) => isPrivateAddress(a.address))) {
    throw new StoryFetchError("That link points at a private or internal address, so it can't be imported.", "blocked");
  }
  return addrs[0]!;
}

/** GET with checks on every hop. */
export async function safeGet(raw: string, deps: FetchDeps = {}, accept = "text/html,application/xhtml+xml,text/plain;q=0.9"): Promise<TransportResponse & { url: URL }> {
  let url = checkUrl(raw);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const pinned = await resolvePublic(url, deps);
    const res = await (deps.transport ?? defaultTransport)(url, pinned, accept);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      if (hop === MAX_REDIRECTS) throw new StoryFetchError("That link redirects too many times.", "failed");
      url = checkUrl(new URL(res.headers.location, url).toString());
      if (manualOnlySite(url)) throw new StoryFetchError(`The link redirects to ${manualOnlySite(url)}, which doesn't allow automated reading. Paste the story text instead.`, "manual");
      continue;
    }
    return { ...res, url };
  }
  throw new StoryFetchError("That link redirects too many times.", "failed");
}

async function robotsPermit(url: URL, deps: FetchDeps): Promise<boolean> {
  let res: TransportResponse;
  try {
    res = await safeGet(`${url.origin}/robots.txt`, deps, "text/plain");
  } catch (e) {
    if (e instanceof StoryFetchError && e.code === "blocked") throw e;
    return false; // can't confirm we're allowed: don't fetch
  }
  if (res.status >= 400 && res.status < 500) return true; // no robots.txt
  if (res.status !== 200) return false;
  return robotsAllows(res.body, url.pathname + url.search);
}

export type FetchedStory = { url: string; title: string; text: string; via: "github-api" | "page" };

/** Fetch the story behind a public URL, or throw StoryFetchError with a plain-English reason. */
export async function fetchStory(raw: string, deps: FetchDeps = {}): Promise<FetchedStory> {
  const url = checkUrl(raw);
  const manual = manualOnlySite(url);
  if (manual) throw new StoryFetchError(`${manual}'s terms don't allow automated reading. Open the post yourself and paste the story text below.`, "manual");

  const gh = githubIssueApi(url);
  if (gh) {
    const accept = "application/vnd.github+json";
    const issue = await safeGet(gh.issue, deps, accept);
    if (issue.status !== 200) throw new StoryFetchError(`GitHub answered ${issue.status}. Check the issue is public.`, "failed");
    const data = JSON.parse(issue.body) as { title?: string; body?: string | null };
    let comments: { body?: string | null }[] = [];
    try {
      const c = await safeGet(gh.comments, deps, accept);
      if (c.status === 200) comments = JSON.parse(c.body);
    } catch {
      // The issue alone is enough.
    }
    const text = [data.body ?? "", ...comments.map((c) => c.body ?? "")].filter(Boolean).join("\n\n---\n\n").slice(0, MAX_TEXT_CHARS);
    return { url: url.toString(), title: String(data.title ?? "").slice(0, 300), text, via: "github-api" };
  }

  if (!(await robotsPermit(url, deps))) {
    throw new StoryFetchError("That site's robots.txt asks automated tools not to read this page. Paste the story text instead.", "manual");
  }
  const res = await safeGet(url.toString(), deps);
  if (res.status !== 200) throw new StoryFetchError(`The site answered ${res.status}. Check the link opens without signing in.`, "failed");
  const type = (res.headers["content-type"] ?? "").toLowerCase();
  if (!/^(text\/html|application\/xhtml\+xml|text\/plain)/.test(type)) {
    throw new StoryFetchError("That link isn't a web page (only HTML or plain text can be imported).", "failed");
  }
  const { title, text } = type.startsWith("text/plain") ? { title: "", text: res.body.slice(0, MAX_TEXT_CHARS) } : htmlToText(res.body);
  return { url: res.url.toString(), title: title.slice(0, 300), text, via: "page" };
}
