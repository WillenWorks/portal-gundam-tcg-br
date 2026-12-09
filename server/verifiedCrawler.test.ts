import { describe, expect, it, vi } from "vitest";
import { createCrawlerVerifier, isCrawlerUserAgent } from "./verifiedCrawler";

const GOOGLEBOT_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

function resolver(reverse: Record<string, string[]>, lookup: Record<string, string[]>) {
  return {
    reverse: vi.fn(async (ip: string) => {
      if (!reverse[ip]) throw new Error("ENOTFOUND");
      return reverse[ip];
    }),
    lookup: vi.fn(async (host: string) => lookup[host] ?? []),
  };
}

describe("isCrawlerUserAgent", () => {
  it("reconhece Googlebot, a ferramenta de inspeção e o Bing", () => {
    expect(isCrawlerUserAgent(GOOGLEBOT_UA)).toBe(true);
    expect(isCrawlerUserAgent("Mozilla/5.0 (compatible; Google-InspectionTool/1.0)")).toBe(true);
    expect(isCrawlerUserAgent("Mozilla/5.0 (compatible; bingbot/2.0)")).toBe(true);
    expect(isCrawlerUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120")).toBe(false);
    expect(isCrawlerUserAgent(undefined)).toBe(false);
  });
});

describe("createCrawlerVerifier", () => {
  it("confirma o IP com DNS reverso no domínio do Google e DNS direto de volta ao mesmo IP", async () => {
    const r = resolver({ "66.249.66.1": ["crawl-66-249-66-1.googlebot.com"] }, { "crawl-66-249-66-1.googlebot.com": ["66.249.66.1"] });
    const v = createCrawlerVerifier(r);
    expect(await v.isVerified("66.249.66.1", GOOGLEBOT_UA)).toBe(true);
  });

  it("recusa quem só escreve Googlebot no user-agent", async () => {
    const r = resolver({ "203.0.113.9": ["host.exemplo.com"] }, {});
    expect(await createCrawlerVerifier(r).isVerified("203.0.113.9", GOOGLEBOT_UA)).toBe(false);
  });

  it("recusa DNS reverso falso (nome do Google que não volta ao IP)", async () => {
    const r = resolver({ "203.0.113.9": ["crawl-1.googlebot.com"] }, { "crawl-1.googlebot.com": ["66.249.66.1"] });
    expect(await createCrawlerVerifier(r).isVerified("203.0.113.9", GOOGLEBOT_UA)).toBe(false);
  });

  it("nem consulta o DNS sem user-agent de robô, e guarda o resultado por IP", async () => {
    const r = resolver({ "66.249.66.1": ["crawl.googlebot.com"] }, { "crawl.googlebot.com": ["66.249.66.1"] });
    const v = createCrawlerVerifier(r);
    expect(await v.isVerified("66.249.66.1", "Mozilla/5.0 Chrome")).toBe(false);
    expect(r.reverse).not.toHaveBeenCalled();
    await Promise.all([v.isVerified("66.249.66.1", GOOGLEBOT_UA), v.isVerified("66.249.66.1", GOOGLEBOT_UA)]);
    await v.isVerified("66.249.66.1", GOOGLEBOT_UA);
    expect(r.reverse).toHaveBeenCalledTimes(1);
  });

  it("refaz a verificação depois de 24 horas", async () => {
    let t = 0;
    const r = resolver({ "66.249.66.1": ["crawl.googlebot.com"] }, { "crawl.googlebot.com": ["66.249.66.1"] });
    const v = createCrawlerVerifier(r, () => t);
    await v.isVerified("66.249.66.1", GOOGLEBOT_UA);
    t = 25 * 60 * 60 * 1000;
    await v.isVerified("66.249.66.1", GOOGLEBOT_UA);
    expect(r.reverse).toHaveBeenCalledTimes(2);
  });
});
