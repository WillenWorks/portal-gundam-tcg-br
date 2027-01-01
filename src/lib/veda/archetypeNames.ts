/* Um nome só por deck. A Egman nomeia pela Unit principal ("Shining Gundam") e a DigiLab pelo apelido da comunidade
 * ("Red / White MF"): o mesmo deck aparecia duas vezes no ranking, cada linha com parte das listas.
 *
 * Só entra em `archetypeGroups.json` par conferido pelas listas (cópias em comum entre as médias dos dois nomes) ou erro de
 * digitação. Variante de um deck (ex.: "ZZ / Aerial Ping") continua com nome próprio. O passo "nomes parecidos" do workflow
 * Dados do site (scripts/meta-sources/nomes-parecidos.mjs) aponta os candidatos novos. */
import groups from "./archetypeGroups.json" with { type: "json" };

type Group = { slug: string; name: string; aliases: string[] };

const BY_SLUG = new Map((groups as Group[]).flatMap((g) => [g.slug, ...g.aliases].map((slug) => [slug, g] as const)));

/** endereço e nome usados no site; deck fora dos grupos volta como veio */
export function canonicalArchetype(slug: string, name: string): { slug: string; name: string } {
  const group = BY_SLUG.get(slug);
  return group ? { slug: group.slug, name: group.name } : { slug, name };
}

/** /arquetipos/<nome antigo> leva para a página atual; `null` = o endereço já é o atual */
export function movedArchetypeSlug(slug: string): string | null {
  const group = BY_SLUG.get(slug);
  return group && group.slug !== slug ? group.slug : null;
}

/** todos os endereços que já foram deste deck (o atual primeiro) */
export function archetypeSlugs(slug: string): string[] {
  const group = BY_SLUG.get(slug);
  return group ? [group.slug, ...group.aliases] : [slug];
}
