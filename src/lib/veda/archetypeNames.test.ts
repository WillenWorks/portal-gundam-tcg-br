import { describe, expect, it } from "vitest";
import groups from "./archetypeGroups.json";
import { archetypeSlugs, canonicalArchetype, movedArchetypeSlug } from "./archetypeNames";

describe("nome único por arquétipo", () => {
  it("leva o nome antigo para o atual e deixa os outros como estão", () => {
    expect(canonicalArchetype("red-white-mf", "Red / White MF")).toEqual({ slug: "red-white-shining-gundam", name: "Shining Gundam" });
    expect(canonicalArchetype("red-white-zz-aerial-ping", "Red / White ZZ / Aerial Ping")).toEqual({ slug: "red-white-zz-aerial-ping", name: "Red / White ZZ / Aerial Ping" });
    expect(movedArchetypeSlug("red-white-mf")).toBe("red-white-shining-gundam");
    expect(movedArchetypeSlug("red-white-shining-gundam")).toBeNull();
    expect(movedArchetypeSlug("red-white-zz-gundam")).toBeNull();
    expect(archetypeSlugs("red-white-shining-gundam")).toEqual(["red-white-shining-gundam", "red-white-mf"]);
    expect(archetypeSlugs("red-white-zz-gundam")).toEqual(["red-white-zz-gundam"]);
  });

  it("cada endereço pertence a um grupo só e as cores do grupo são as mesmas", () => {
    const all = groups.flatMap((g) => [g.slug, ...g.aliases]);
    expect(new Set(all).size).toBe(all.length);
    const colors = (slug: string) => slug.split("-").slice(0, 2).join("-");
    for (const g of groups) for (const alias of g.aliases) expect(colors(alias)).toBe(colors(g.slug));
  });
});
