import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseGuide } from "./guideContent.ts";

describe("parseGuide", () => {
  it("lê o cabeçalho, tira aspas e normaliza as tags", () => {
    const g = parseGuide('---\ntitle: "Glossário: termos"\nslug: glossario-gundam\nexcerpt: Resumo.\ntags: Guia, Glossário\n---\n## Seção\n\nTexto\n');
    expect(g).toEqual({ title: "Glossário: termos", slug: "glossario-gundam", excerpt: "Resumo.", tags: ["guia", "glossario"], contentMd: "## Seção\n\nTexto\n" });
  });
  it("recusa arquivo sem cabeçalho, sem título ou com slug inválido", () => {
    expect(() => parseGuide("## só texto")).toThrow(/cabeçalho/);
    expect(() => parseGuide("---\nslug: a\nexcerpt: b\n---\nx")).toThrow(/title/);
    expect(() => parseGuide("---\ntitle: a\nslug: Com Espaço\nexcerpt: b\n---\nx")).toThrow(/slug/);
  });
  it("todos os guias de content/guias são válidos e têm slugs diferentes", () => {
    const dir = join(process.cwd(), "content/guias");
    const guides = readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => parseGuide(readFileSync(join(dir, f), "utf8")));
    expect(guides.length).toBeGreaterThanOrEqual(5);
    expect(new Set(guides.map((g) => g.slug)).size).toBe(guides.length);
    for (const g of guides) {
      expect(g.tags).toContain("guia");
      // link interno para outro guia aponta para um slug que existe
      for (const [, slug] of g.contentMd.matchAll(/\]\(\/articles\/([a-z0-9-]+)\)/g)) expect(guides.map((x) => x.slug)).toContain(slug);
    }
  });
});
