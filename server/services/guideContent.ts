/* Guias fixos do site, escritos em content/guias/*.md e publicados no banco por scripts/publicar-guias.ts
 * (tarefa "guias-publicar" da Manutenção da VPS). Cada arquivo começa com um cabeçalho simples:
 *   ---
 *   title: Título do guia
 *   slug: endereco-do-guia
 *   excerpt: Resumo de uma linha.
 *   tags: guia, iniciantes
 *   ---
 * e depois vem o texto em Markdown. */
import { normalizePostTags } from "../../src/lib/postTags.ts";

export type GuideFile = { title: string; slug: string; excerpt: string; tags: string[]; contentMd: string };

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
  return { title, slug, excerpt, tags: normalizePostTags((fields.tags ?? "").split(",")), contentMd: `${contentMd}\n` };
}
