import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseGuide } from "./guideContent.ts";

describe("parseGuide", () => {
  it("lê o cabeçalho, tira aspas e normaliza as tags", () => {
    const g = parseGuide('---\ntitle: "Glossário: termos"\nslug: glossario-gundam\nexcerpt: Resumo.\ntags: Guia, Glossário\n---\n## Seção\n\nTexto\n');
    expect(g).toEqual({ title: "Glossário: termos", slug: "glossario-gundam", excerpt: "Resumo.", tags: ["guia", "glossario"], contentMd: "## Seção\n\nTexto\n", art: { cover: null, instagram: null, story: null } });
  });
  it("recusa arquivo sem cabeçalho, sem título ou com slug inválido", () => {
    expect(() => parseGuide("## só texto")).toThrow(/cabeçalho/);
    expect(() => parseGuide("---\nslug: a\nexcerpt: b\n---\nx")).toThrow(/title/);
    expect(() => parseGuide("---\ntitle: a\nslug: Com Espaço\nexcerpt: b\n---\nx")).toThrow(/slug/);
    expect(() => parseGuide("---\ntitle: a\nslug: a\nexcerpt: b\ncover: https://x.com/a.jpg\n---\nx")).toThrow(/cover/);
  });
  it("todos os guias de content/guias são válidos e têm slugs diferentes", () => {
    const dir = join(process.cwd(), "content/guias");
    const guides = readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => parseGuide(readFileSync(join(dir, f), "utf8")));
    expect(guides.length).toBeGreaterThanOrEqual(5);
    expect(new Set(guides.map((g) => g.slug)).size).toBe(guides.length);
    for (const g of guides) {
      expect(g.tags).toContain("guia");
      // as três artes existem em public/guias
      for (const file of [g.art.cover, g.art.instagram, g.art.story]) {
        expect(file).toBeTruthy();
        expect(existsSync(join(process.cwd(), "public", file!))).toBe(true);
      }
      // link interno para outro guia aponta para um slug que existe
      for (const [, slug] of g.contentMd.matchAll(/\]\(\/articles\/([a-z0-9-]+)\)/g)) expect(guides.map((x) => x.slug)).toContain(slug);
    }
  });
});
