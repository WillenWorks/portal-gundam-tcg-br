/* Guias fixos do site, escritos em content/guias/*.md e publicados no banco por scripts/publicar-guias.ts
 * (tarefa "guias-publicar" da Manutenção da VPS). Cada arquivo começa com um cabeçalho simples:
 *   ---
 *   title: Título do guia
 *   slug: endereco-do-guia
 *   excerpt: Resumo de uma linha.
 *   tags: guia, iniciantes
 *   cover: /guias/endereco-do-guia-capa.jpg        (capa do site, 16:9; opcional)
 *   instagram: /guias/endereco-do-guia-instagram.jpg  (post 4:5; opcional)
 *   story: /guias/endereco-do-guia-story.jpg        (Story 9:16; opcional)
 *   ---
 * e depois vem o texto em Markdown. As artes saem de scripts/gerar-capas-guias.mjs para public/guias. */
import { normalizePostTags } from "../../src/lib/postTags.ts";

export type GuideArt = { cover: string | null; instagram: string | null; story: string | null };
export type GuideFile = { title: string; slug: string; excerpt: string; tags: string[]; contentMd: string; art: GuideArt };

const artPath = (field: string, value: string | undefined): string | null => {
  if (!value) return null;
  if (!/^\/guias\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/.test(value)) throw new Error(`${field} inválido: ${value}`);
  return value;
};

const unquote = (value: string) => value.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");

export function parseGuide(source: string): GuideFile {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source.replace(/\r/g, ""));
  if (!match) throw new Error("cabeçalho --- ausente");
  const fields: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const kv = /^([a-z]+):\s*(.*)$/.exec(line.trim());
    if (kv) fields[kv[1]] = unquote(kv[2]);
  }
  const { title, slug, excerpt } = fields;
  if (!title) throw new Error("title ausente");
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error(`slug inválido: ${slug ?? ""}`);
  if (!excerpt) throw new Error("excerpt ausente");
  const contentMd = match[2].trim();
  if (!contentMd) throw new Error("texto vazio");
  const art = { cover: artPath("cover", fields.cover), instagram: artPath("instagram", fields.instagram), story: artPath("story", fields.story) };
  return { title, slug, excerpt, tags: normalizePostTags((fields.tags ?? "").split(",")), contentMd: `${contentMd}\n`, art };
}
