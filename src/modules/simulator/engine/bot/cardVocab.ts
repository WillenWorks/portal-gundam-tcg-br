import type { CardDef } from "../types";
import type { EffectSpec } from "../effectSpec";

/**
 * Vocabulário de cartas para a rede do bot: cada carta vira um vetor de tamanho FIXO (`CARD_VOCAB_SIZE`) descrevendo
 * O QUE ELA FAZ — atributos, keywords, famílias de efeito, gatilhos e requisitos — e não QUAL carta ela é. Assim a
 * rede aprende o valor de padrões ("Command que tira Unit inimiga", "Unit que vive do trash", "bloqueador que
 * descansa") e uma carta nova escrita com o mesmo vocabulário de primitivas já é legível sem treino específico
 * (spoiler → base de treino).
 *
 * As famílias agrupam as primitivas (`PrimitiveCall.op`) por função; op nova sem grupo cai em `outroEfeito` — o teste
 * avisa quando isso acontece, pra classificar.
 */

export const CARD_VOCAB_DIMS = [
  // tipo e atributos
  "unit", "pilot", "command", "base", "level", "cost", "ap", "hp", "temLink",
  // keywords da carta
  "kwBlocker", "kwBreach", "kwRepair", "kwFirstStrike", "kwHighManeuver", "kwSuppression", "kwSupport",
  // famílias de efeito (quantos specs da carta têm a família, saturado em 2)
  "danoInimigo", "danoAliado", "destroiInimigo", "descansaInimigo", "deslocaInimigo", "debuffInimigo", "buffAliado",
  "protecao", "compra", "descarte", "recursaoTrash", "exilaDoTrash", "token", "ramp", "moerTrash", "deployExtra",
  "relaxaAtaque", "manipulaDeck", "ativaCommand", "outroEfeito",
  // gatilhos
  "gDeploy", "gAttack", "gPareado", "gDestroyed", "gActivate", "gMain", "gAction", "gBurstEfeito", "gReacao",
  // requisitos / sinergias
  "pedeTrash", "pedeTraco", "pedeLink", "querDanificado", "umaVezPorTurno", "opcional",
] as const;

export type CardVocabDim = (typeof CARD_VOCAB_DIMS)[number];
export const CARD_VOCAB_SIZE = CARD_VOCAB_DIMS.length;
const IDX = new Map<string, number>(CARD_VOCAB_DIMS.map((d, i) => [d, i]));

/** op → família; `targetScope` decide se dano/stat é em inimigo ou aliado */
const OP_FAMILY: Record<string, CardVocabDim | "porAlvo" | null> = {
  damageUnit: "porAlvo", modifyStat: "porAlvo", beginDamageOnlyBattle: "danoInimigo", damageFirstShieldAreaCard: "danoInimigo",
  damageBattlingBaseOrShield: "danoInimigo", destroyFirstShieldAreaCards: "danoInimigo",
  destroy: "destroiInimigo",
  rest: "descansaInimigo", preventActivationNextTurn: "descansaInimigo", preventAttackThisTurn: "descansaInimigo",
  moveZone: "deslocaInimigo", changeAttackTarget: "relaxaAtaque", grantAttackTargetRelax: "relaxaAtaque",
  grantKeyword: "buffAliado", grantDamageModifier: "buffAliado", heal: "buffAliado", setActive: "buffAliado",
  grantDelayedReaction: "buffAliado", copyKeywordsFromTrashCard: "buffAliado",
  preventUnitBattleDamage: "protecao", preventShieldDamage: "protecao", redirectBattleDamage: "protecao",
  protectFriendlyUnitsFromEnemyDestroyEffects: "protecao", grantBattleDamageImmunityUntilTurn: "protecao",
  preventBeingAttackTarget: "protecao",
  draw: "compra", lookAtTopFilterReveal: "compra", searchTrashToHand: "recursaoTrash",
  discardNamed: "descarte",
  deployFromTrashPayingCost: "recursaoTrash", pairCardFromTrashAsPilot: "recursaoTrash", pairFromTrashSearch: "recursaoTrash",
  returnTrashToDeckAndShuffle: "manipulaDeck",
  spawnToken: "token", spawnTokenChoice: "token", spawnTokenCopy: "token", spawnTokenByOwnUnitCount: "token",
  placeResourceFromDeck: "ramp", deployExBase: "ramp", payResourceCost: null,
  millToTrash: "moerTrash",
  deployFromHandTriggered: "deployExtra", deployFromTopFilterReveal: "deployExtra", pairFromHandSearch: "deployExtra",
  deployAsUnit: "deployExtra", deployThisCard: null, addShieldToHand: null,
  moveWithinDeck: "manipulaDeck", moveTopCardToChosenPosition: "manipulaDeck",
  activateMainOf: "ativaCommand",
  thenTrigger: null, chooseMode: null,
};

const KEYWORDS: Array<[string, CardVocabDim]> = [
  ["Blocker", "kwBlocker"], ["Breach", "kwBreach"], ["Repair", "kwRepair"], ["First Strike", "kwFirstStrike"],
  ["High-Maneuver", "kwHighManeuver"], ["Suppression", "kwSuppression"], ["Support", "kwSupport"],
];

interface Call { op: string; toZone?: string; target?: { kind?: string; group?: { kind?: string } } }

function callsOf(spec: EffectSpec): Call[] {
  const s = spec as unknown as { cost?: Call[]; actions?: Call[]; condition?: { then?: Call[]; else?: Call[] }; condition2?: { then?: Call[]; else?: Call[] } };
  return [...(s.cost ?? []), ...(s.condition?.then ?? []), ...(s.condition?.else ?? []), ...(s.condition2?.then ?? []), ...(s.condition2?.else ?? []), ...(s.actions ?? [])];
}

/** família de uma op dentro de um spec, ou null quando a op é estrutural (pagar custo, encadear) */
export function familyOf(op: string, spec: EffectSpec, call?: Call): CardVocabDim | null {
  if (op === "moveZone") return moveZoneFamily(spec, call);
  // GD07-102 "increase the next damage it receives by 1": numa inimiga é prejuízo pra ela, não proteção
  if (op === "grantDamageModifier" && ((spec as unknown as { targetScope?: string | null }).targetScope ?? "").startsWith("enemy")) return "debuffInimigo";
  const fam = op in OP_FAMILY ? OP_FAMILY[op] : "outroEfeito";
  if (fam !== "porAlvo") return fam as CardVocabDim | null;
  const scope = (spec as unknown as { targetScope?: string | null }).targetScope ?? "";
  const aliado = scope.startsWith("friendly") || scope === "ownResource";
  if (op === "damageUnit") return aliado ? "danoAliado" : "danoInimigo";
  return aliado ? "buffAliado" : "debuffInimigo";
}

/** moveZone é genérica: o destino e a origem dizem o que ela é */
function moveZoneFamily(spec: EffectSpec, call?: Call): CardVocabDim | null {
  const scope = (spec as unknown as { targetScope?: string | null }).targetScope ?? "";
  const kind = call?.target?.kind ?? "";
  if (call?.toZone === "exile" && call.target?.group?.kind === "firstNInTrash") return "exilaDoTrash";
  if (kind === "self" || kind === "selfPairedPilot") return null;
  if (scope.startsWith("enemy")) return "deslocaInimigo";
  if (call?.toZone === "hand" && /from your trash/i.test(spec.sourceText ?? "")) return "recursaoTrash";
  return null;
}

function triggerDims(trigger: string): CardVocabDim[] {
  const t = trigger.toLowerCase();
  const out: CardVocabDim[] = [];
  if (t.includes("deploy")) out.push("gDeploy");
  if (t.startsWith("attack")) out.push("gAttack");
  if (t.includes("paired") || t.includes("linked") || t.includes("pairing")) out.push("gPareado");
  if (t.startsWith("destroyed")) out.push("gDestroyed");
  if (t.startsWith("activate")) out.push("gActivate");
  if (t === "main" || t.includes("·main") || t === "aftermain") out.push("gMain");
  if (t.includes("action")) out.push("gAction");
  if (t.startsWith("reaction") || t.startsWith("delayed")) out.push("gReacao");
  return out;
}

/** só os Bursts que fazem algo além do padrão (pôr o escudo na mão / baixar a própria Base) */
function isRealBurst(spec: EffectSpec): boolean {
  return spec.trigger.startsWith("Burst") && callsOf(spec).some((c) => c.op !== "addShieldToHand" && c.op !== "deployThisCard");
}

/**
 * Vetor do vocabulário para uma carta. Determinístico; valores em [0, 1]. `specs` = os EffectSpecs DESTA carta.
 */
export function cardVocabVector(def: CardDef, specs: readonly EffectSpec[]): Float32Array {
  const v = new Float32Array(CARD_VOCAB_SIZE);
  const set = (d: CardVocabDim, x: number) => { v[IDX.get(d)!] = x; };
  const bump = (d: CardVocabDim) => { const i = IDX.get(d)!; v[i] = Math.min(1, v[i] + 0.5); };

  set("unit", def.cardType === "UNIT" ? 1 : 0);
  set("pilot", def.cardType === "PILOT" ? 1 : 0);
  set("command", def.cardType === "COMMAND" ? 1 : 0);
  set("base", def.cardType === "BASE" ? 1 : 0);
  set("level", Math.min(1, (def.level ?? 0) / 8));
  set("cost", Math.min(1, (def.cost ?? 0) / 8));
  set("ap", Math.min(1, (def.ap ?? 0) / 8));
  set("hp", Math.min(1, (def.hp ?? 0) / 8));
  set("temLink", def.link ? 1 : 0);

  const kws = [...(def.effectKeywords ?? []), ...(def.keywordTags ?? [])].join("|");
  for (const [name, dim] of KEYWORDS) if (kws.includes(name)) set(dim, 1);

  for (const spec of specs) {
    if (spec.trigger.startsWith("Burst") && !isRealBurst(spec)) continue;
    const fams = new Set<CardVocabDim>();
    for (const call of callsOf(spec)) {
      const fam = familyOf(call.op, spec, call);
      if (fam) fams.add(fam);
      if (call.op === "grantKeyword") {
        const kw = JSON.stringify(call);
        for (const [name, dim] of KEYWORDS) if (kw.includes(name)) bump(dim);
      }
    }
    for (const f of fams) bump(f);
    for (const g of triggerDims(spec.trigger)) bump(g);
    if (isRealBurst(spec)) bump("gBurstEfeito");

    const text = spec.sourceText ?? "";
    const pred = spec.condition?.predicate ?? "";
    if (/trash/i.test(text) || /Trash/.test(pred)) bump("pedeTrash");
    if (/Trait/.test(pred) || /\((?!Lv)[A-Z][^)]*\)/.test(text)) bump("pedeTraco");
    if (/[Dd]amaged/.test(pred) || /this Unit is damaged|while .*damaged/i.test(text)) bump("querDanificado");
    if (/Link/.test(pred) || /Link Unit/i.test(text)) bump("pedeLink");
    if (spec.oncePerTurn || /Once per Turn/i.test(text)) set("umaVezPorTurno", 1);
    if (spec.optional) set("opcional", 1);
  }
  return v;
}

/** cache por código — os specs de uma carta não mudam durante a partida */
export function makeCardVocab(allSpecs: readonly EffectSpec[]): (def: CardDef) => Float32Array {
  const byCode = new Map<string, EffectSpec[]>();
  for (const s of allSpecs) {
    const list = byCode.get(s.cardCode);
    if (list) list.push(s);
    else byCode.set(s.cardCode, [s]);
  }
  // A chave leva os campos que o vetor lê: o mesmo código pode vir com status diferentes (Units montadas na régua de
  // situações), e o cache só pelo código devolvia o vetor da primeira definição vista.
  const byDef = new WeakMap<CardDef, Float32Array>();
  const cache = new Map<string, Float32Array>();
  return (def) => {
    let v = byDef.get(def);
    if (v) return v;
    const key = `${def.code}|${def.cardType}|${def.level}|${def.cost}|${def.ap}|${def.hp}|${def.link ? 1 : 0}|${(def.effectKeywords ?? []).join(",")}|${(def.keywordTags ?? []).join(",")}`;
    v = cache.get(key);
    if (!v) {
      v = cardVocabVector(def, byCode.get(def.code) ?? []);
      cache.set(key, v);
    }
    byDef.set(def, v);
    return v;
  };
}

/** ops que o vocabulário ainda não classifica (para o teste avisar) */
export function unclassifiedOps(allSpecs: readonly EffectSpec[]): string[] {
  const out = new Set<string>();
  for (const s of allSpecs) for (const c of callsOf(s)) if (!(c.op in OP_FAMILY)) out.add(c.op);
  return [...out].sort();
}
