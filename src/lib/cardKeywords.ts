/* Keywords de uma carta a partir do texto, com um vocabulário só: é o que o filtro do catálogo e a análise de deck usam.
 * O gatilho vale só entre colchetes ("[Deploy]", "【Deploy】"); "Deploy this card" no texto corrido não conta. Nome de Piloto
 * também vem entre colchetes ("[Asemu Asuno]") e fica de fora. `cardKeywordPatterns.json` também é lido por
 * prisma/extract-keyword-effects.mjs. */
import patterns from "./cardKeywordPatterns.json" with { type: "json" };

const compile = (source: Record<string, string>) => Object.entries(source).map(([name, pattern]) => ({ name, regex: new RegExp(pattern, "i") }));
const EFFECT = compile(patterns.effect);
const TRIGGER = compile(patterns.trigger);

/** As 7 keywords de efeito oficiais (CR 13). */
export const EFFECT_KEYWORDS: string[] = EFFECT.map((item) => item.name);
export const TRIGGER_KEYWORDS: string[] = TRIGGER.map((item) => item.name);

const namesIn = (list: typeof EFFECT, text: string) => list.filter((item) => item.regex.test(text)).map((item) => item.name);

/** Só o nome, sem o número: "<Breach 3>" → "Breach". */
export const effectKeywordsIn = (text: string) => namesIn(EFFECT, text);
/** Só o nome, sem o qualificador: "【During Pair･(Zeon) Pilot】" → "During Pair"; "【Activate･Main】" → "Activate". */
export const triggerKeywordsIn = (text: string) => namesIn(TRIGGER, text);

/** Valor do filtro `?keyword=`: aceita "Breach 3", "<Blocker>" e "Activate･Main" de links; desconhecido volta como veio. */
export function keywordFilterName(value: string): string {
  const name = value.replace(/[<>[\]【】]/g, "").trim();
  const known = [...EFFECT_KEYWORDS, ...TRIGGER_KEYWORDS].find((item) => item.toLowerCase() === name.toLowerCase());
  return known ?? effectKeywordsIn(name)[0] ?? triggerKeywordsIn(`[${name}]`)[0] ?? name;
}
