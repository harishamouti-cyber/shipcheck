import { describe, expect, it } from "vitest";
import {
  StoryFetchError,
  checkUrl,
  fetchStory,
  githubIssueApi,
  htmlToText,
  isPrivateAddress,
  robotsAllows,
  safeGet,
  type FetchDeps,
  type Resolved,
  type TransportResponse,
} from "../lib/learning/fetch-story";
import { ImportFetchError, copiedRuns, importPublicStory, validateStory } from "../lib/learning/import";
import { accuracyLine, parseGuidelines, parseSpec } from "../lib/learning/review";
import { DemoProvider } from "../lib/ai/providers/demo";
import type { AiProvider, AiRequest, AiResponse } from "../lib/ai/types";

/** Fake network: DNS answers and responses per URL, recording every request. */
function fakeNet(opts: { dns?: Record<string, string[]>; pages: Record<string, Partial<TransportResponse>> }) {
  const requests: { url: string; pinned: Resolved }[] = [];
  const deps: FetchDeps = {
    lookup: async (host) => (opts.dns?.[host] ?? ["93.184.216.34"]).map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
    transport: async (url, pinned) => {
      requests.push({ url: url.toString(), pinned });
      const p = opts.pages[url.toString()];
      if (!p) return { status: 404, headers: {}, body: "" };
      return { status: p.status ?? 200, headers: p.headers ?? { "content-type": "text/html; charset=utf-8" }, body: p.body ?? "" };
    },
  };
  return { deps, requests };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof StoryFetchError ? e.code : e instanceof ImportFetchError ? e.fetchCode : `other: ${(e as Error).message}`;
  }
  return "resolved";
};

const STORY = `<html><head><title>Rejected for camera permission</title><script>var secret = 1;</script></head>
<body><nav>Home Forums Sign in</nav><article><h1>Rejected under Guideline 5.1.1</h1>
<p>We submitted version two of our receipt scanner last week and the reviewer said our camera permission prompt did not explain why the camera was needed.</p>
<p>The message mentioned ITMS-90683 for a missing photo library string as well. We rewrote the NSCameraUsageDescription text to describe scanning receipts and added the photo library key, then the next build was approved within a day.</p>
</article><footer>© Forum</footer></body></html>`;

describe("URL checks (SSRF guard)", () => {
  it.each([
    ["http://example.com/story", /https/],
    ["ftp://example.com/x", /https/],
    ["https://user:pw@example.com/x", /user name/],
    ["https://example.com:8443/x", /port/],
    ["https://127.0.0.1/x", /IP address/],
    ["https://[::1]/x", /IP address/],
    ["https://169.254.169.254/latest/meta-data", /IP address/],
    ["https://localhost/x", /internal/],
    ["https://intranet/x", /internal/],
    ["https://printer.local/x", /internal/],
    ["https://db.internal/x", /internal/],
    ["not a url", /valid link/],
    [`https://example.com/${"a".repeat(2100)}`, /2,000/],
  ])("refuses %s", (url, msg) => {
    expect(() => checkUrl(url)).toThrow(msg);
  });

  it("accepts normal https links and drops the fragment", () => {
    expect(checkUrl(" https://developer.apple.com/forums/thread/123#reply-4 ").toString()).toBe("https://developer.apple.com/forums/thread/123");
    expect(checkUrl("https://example.com:443/x").toString()).toBe("https://example.com/x");
  });

  it.each(["10.1.2.3", "127.0.0.1", "169.254.169.254", "172.20.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1", "::ffff:a00:1", "0:0:0:0:0:ffff:7f00:1", "64:ff9b::a00:1", "2002:a00:1::", "not-an-ip"])(
    "treats %s as private",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );

  it.each(["93.184.216.34", "17.253.144.10", "2606:2800:220:1:248:1893:25c8:1946", "::ffff:93.184.216.34"])("treats %s as public", (ip) =>
    expect(isPrivateAddress(ip)).toBe(false),
  );

  it("refuses a public name that resolves to a private address, before connecting", async () => {
    const net = fakeNet({ dns: { "evil.example": ["93.184.216.34", "10.0.0.5"] }, pages: { "https://evil.example/": { body: "x" } } });
    expect(await code(safeGet("https://evil.example/", net.deps))).toBe("blocked");
    expect(net.requests).toHaveLength(0);
  });

  it("pins the connection to the address it checked", async () => {
    const net = fakeNet({ dns: { "blog.example": ["93.184.216.34"] }, pages: { "https://blog.example/post": { body: "ok" } } });
    await safeGet("https://blog.example/post", net.deps);
    expect(net.requests[0]!.pinned).toEqual({ address: "93.184.216.34", family: 4 });
  });

  it("checks every redirect hop: no redirect to http, metadata IPs or internal names", async () => {
    for (const location of ["http://blog.example/x", "https://169.254.169.254/latest", "https://localhost/admin", "https://inside.example/x"]) {
      const net = fakeNet({
        dns: { "inside.example": ["192.168.0.10"] },
        pages: { "https://blog.example/a": { status: 302, headers: { location } } },
      });
      expect(await code(safeGet("https://blog.example/a", net.deps))).toBe("blocked");
      expect(net.requests.map((r) => r.url)).toEqual(["https://blog.example/a"]);
    }
  });

  it("gives up after 3 redirects", async () => {
    const pages: Record<string, Partial<TransportResponse>> = {};
    for (let i = 0; i < 6; i++) pages[`https://blog.example/${i}`] = { status: 301, headers: { location: `/${i + 1}` } };
    expect(await code(safeGet("https://blog.example/0", fakeNet({ pages }).deps))).toBe("failed");
  });
});

describe("respecting site terms", () => {
  it("never fetches Reddit or X: the admin pastes the text instead", async () => {
    const net = fakeNet({ pages: {} });
    expect(await code(fetchStory("https://www.reddit.com/r/iOSProgramming/comments/abc/rejected/", net.deps))).toBe("manual");
    expect(await code(fetchStory("https://x.com/someone/status/1", net.deps))).toBe("manual");
    expect(net.requests).toHaveLength(0);
  });

  it("honours robots.txt (our agent's group first, then *)", () => {
    const robots = "User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: OkayedStoryImporter\nDisallow: /forums/drafts\n";
    expect(robotsAllows(robots, "/private/x")).toBe(true); // our own group wins over *
    expect(robotsAllows(robots, "/forums/drafts/1")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /private\nAllow: /private/ok", "/private/ok/1")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow: /private", "/private/x")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /*.json$", "/a/b.json")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /*.json$", "/a/b.json?x")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow:", "/anything")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow: /", "/anything")).toBe(false);
  });

  it("doesn't fetch a page robots.txt disallows", async () => {
    const net = fakeNet({
      pages: {
        "https://blog.example/robots.txt": { headers: { "content-type": "text/plain" }, body: "User-agent: *\nDisallow: /" },
        "https://blog.example/post": { body: STORY },
      },
    });
    expect(await code(fetchStory("https://blog.example/post", net.deps))).toBe("manual");
    expect(net.requests.map((r) => r.url)).toEqual(["https://blog.example/robots.txt"]);
  });

  it("reads GitHub issues through GitHub's public API", async () => {
    expect(githubIssueApi(new URL("https://github.com/fastlane/fastlane/issues/21000"))).toEqual({
      issue: "https://api.github.com/repos/fastlane/fastlane/issues/21000",
      comments: "https://api.github.com/repos/fastlane/fastlane/issues/21000/comments?per_page=15",
    });
    expect(githubIssueApi(new URL("https://github.com/fastlane/fastlane"))).toBeNull();
    const net = fakeNet({
      pages: {
        "https://api.github.com/repos/fastlane/fastlane/issues/1": { headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Upload rejected", body: "ITMS-91053 missing privacy manifest" }) },
        "https://api.github.com/repos/fastlane/fastlane/issues/1/comments?per_page=15": { headers: { "content-type": "application/json" }, body: JSON.stringify([{ body: "Add PrivacyInfo.xcprivacy" }]) },
      },
    });
    const story = await fetchStory("https://github.com/fastlane/fastlane/issues/1", net.deps);
    expect(story).toMatchObject({ via: "github-api", title: "Upload rejected" });
    expect(story.text).toContain("ITMS-91053");
    expect(story.text).toContain("PrivacyInfo.xcprivacy");
  });

  it("reads the article text of an HTML page, without scripts or navigation", async () => {
    const { title, text } = htmlToText(STORY);
    expect(title).toBe("Rejected for camera permission");
    expect(text).toContain("Guideline 5.1.1");
    expect(text).not.toMatch(/secret|Sign in|© Forum/);
    expect(htmlToText("<p>a &amp; b &#x27;c&#39; &nbsp;d</p>").text).toBe("a & b 'c' d");
  });

  it("refuses non-text content", async () => {
    const net = fakeNet({ pages: { "https://blog.example/file.zip": { headers: { "content-type": "application/zip" }, body: "PK" } } });
    expect(await code(fetchStory("https://blog.example/file.zip", net.deps))).toBe("failed");
  });
});

/** Fake provider that replays scripted answers. */
class Scripted implements AiProvider {
  readonly name = "fake";
  readonly model = "fake-1";
  calls: AiRequest[] = [];
  constructor(private answers: unknown[]) {}
  async generate(req: AiRequest): Promise<AiResponse> {
    this.calls.push(req);
    const a = this.answers[Math.min(this.calls.length - 1, this.answers.length - 1)];
    return { text: JSON.stringify(a), provider: this.name, model: this.model, inputTokens: 10, outputTokens: 10 };
  }
}

const GOOD = {
  platform: "ios",
  guidelines: ["5.1.1"],
  storeCodes: ["ITMS-90683"],
  summary: "An iOS app was turned down because its camera prompt gave no reason; a missing photo-library string was also flagged.",
  rootCause: "The reviewer couldn't tell from the permission text what the camera was for.",
  trigger: "A generic camera usage description and no photo library key.",
  fix: "Explain the receipt-scanning feature in the camera prompt and add the photo library key.",
};

describe("importing a public story", () => {
  const pages = { "https://blog.example/robots.txt": { status: 404 }, "https://blog.example/post": { body: STORY } };

  it("paraphrases, links rules in code, and returns only our summary plus the link", async () => {
    const provider = new Scripted([GOOD]);
    const draft = await importPublicStory({ provider, fetch: fakeNet({ pages }).deps }, { url: "https://blog.example/post#top" });
    expect(draft).toMatchObject({ platform: "ios", guidelines: ["5.1.1"], sourceUrl: "https://blog.example/post", via: "page" });
    expect(draft.linkedRuleIds).toContain("IOS-PERM-001"); // matched by ITMS-90683, in code
    expect(provider.calls[0]!.kind).toBe("import");
    expect(provider.calls[0]!.prompt).toContain("<story>");
    expect(Object.keys(draft)).not.toContain("text");
  });

  it("rejects an answer that copies the story and retries", async () => {
    const copy = { ...GOOD, summary: "We rewrote the NSCameraUsageDescription text to describe scanning receipts and added the photo library key." };
    const provider = new Scripted([copy, GOOD]);
    await importPublicStory({ provider, fetch: fakeNet({ pages }).deps }, { url: "https://blog.example/post" });
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]!.prompt).toMatch(/copies text from the story/);
  });

  it("rejects invented guideline numbers", async () => {
    const provider = new Scripted([{ ...GOOD, guidelines: ["2.1"] }, { ...GOOD, fix: "See guideline 4.3 too." }]);
    await expect(importPublicStory({ provider, fetch: fakeNet({ pages }).deps }, { url: "https://blog.example/post" })).rejects.toThrow(/didn't pass/);
  });

  it("uses pasted text for sites that can't be fetched, without touching the network", async () => {
    const net = fakeNet({ pages: {} });
    const text = STORY.replace(/<[^>]+>/g, " ");
    const draft = await importPublicStory({ provider: new Scripted([GOOD]), fetch: net.deps }, { url: "https://www.reddit.com/r/iOSProgramming/comments/abc/", pastedText: text });
    expect(draft).toMatchObject({ via: "pasted", sourceUrl: "https://www.reddit.com/r/iOSProgramming/comments/abc/" });
    expect(net.requests).toHaveLength(0);
  });

  it("asks for pasted text when the page can't be read, and refuses unsafe links even with text", async () => {
    expect(await code(importPublicStory({ provider: new Scripted([GOOD]), fetch: fakeNet({ pages: {} }).deps }, { url: "https://www.reddit.com/r/x/comments/1/" }))).toBe("manual");
    await expect(importPublicStory({ provider: new Scripted([GOOD]) }, { url: "http://127.0.0.1/", pastedText: "x".repeat(500) })).rejects.toThrow(/https/);
    const short = fakeNet({ pages: { "https://blog.example/robots.txt": { status: 404 }, "https://blog.example/post": { body: "<p>Too short</p>" } } });
    expect(await code(importPublicStory({ provider: new Scripted([GOOD]), fetch: short.deps }, { url: "https://blog.example/post" }))).toBe("manual");
  });

  it("works in demo mode without an AI key", async () => {
    const draft = await importPublicStory({ provider: new DemoProvider(), fetch: fakeNet({ pages }).deps }, { url: "https://blog.example/post" });
    expect(draft.guidelines).toEqual(["5.1.1"]);
    expect(draft.storeCodes).toEqual(["ITMS-90683"]);
    expect(draft.summary).toMatch(/^Demo mode/);
  });

  it("refuses to run without a provider", async () => {
    await expect(importPublicStory({ provider: null }, { url: "https://blog.example/post" })).rejects.toThrow(/AI isn't set up/);
  });

  it("copy detection ignores short shared phrases", () => {
    expect(copiedRuns("the camera permission prompt", STORY)).toEqual([]);
    expect(copiedRuns("they said our camera permission prompt did not explain why the camera was needed at all", "the reviewer said our camera permission prompt did not explain why the camera was needed")).toHaveLength(1);
    expect(validateStory("Guideline 5.1.1 text")(GOOD).ok).toBe(false); // ITMS-90683 isn't in that text
  });
});

describe("review form helpers", () => {
  it("parses guideline lists", () => {
    expect(parseGuidelines("5.1.1, 2.3.10 5.1.1(v)")).toEqual({ ok: true, value: ["5.1.1", "2.3.10", "5.1.1(v)"] });
    expect(parseGuidelines("")).toEqual({ ok: true, value: [] });
    expect(parseGuidelines("5.1.1; drop").ok).toBe(false);
  });

  it("validates rule specs", () => {
    const form = (o: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ spec_platform: "ios", spec_severity: "warning", spec_title: "Vague purpose", spec_detection: "Purpose strings with only generic words.", ...o })) f.set(k, v);
      return f;
    };
    const existing = new Set(["IOS-PERM-001"]);
    expect(parseSpec(form({ spec_rule_id: "ios-perm-009" }), existing)).toMatchObject({ ok: true, value: { proposedRuleId: "IOS-PERM-009" } });
    expect(parseSpec(form({ spec_rule_id: "IOS-PERM-001" }), existing).ok).toBe(false);
    expect(parseSpec(form({ spec_rule_id: "nope" }), existing).ok).toBe(false);
    expect(parseSpec(form({ spec_source_url: "http://x.example" }), existing).ok).toBe(false);
    expect(parseSpec(form({ spec_detection: "short" }), existing).ok).toBe(false);
    // Personal details are stripped from what's stored.
    const r = parseSpec(form({ spec_detection: "Reported by jane@example.com: purpose strings with generic words." }), existing);
    expect(r.ok && r.value.detection).toContain("[email]");
  });

  it("only shows an accuracy line once there's enough real data", () => {
    expect(accuracyLine(null)).toBeNull();
    expect(accuracyLine({ caught: 0, rejections: 0 })).toBeNull();
    expect(accuracyLine({ caught: 1, rejections: 2 })).toBeNull(); // a handful of reports proves nothing
    expect(accuracyLine({ caught: 19, rejections: 19 })).toBeNull();
    expect(accuracyLine({ caught: 17, rejections: 24 })).toBe("Caught 17 of the last 24 real rejections");
  });
});
