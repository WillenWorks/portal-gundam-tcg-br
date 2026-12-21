import type { EffectSpec } from "../engine/effectSpec";
import { ST01_EFFECT_SPECS } from "./st01";
import { ST02_EFFECT_SPECS } from "./st02";
import { ST03_EFFECT_SPECS } from "./st03";
import { ST04_EFFECT_SPECS } from "./st04";
import { ST05_EFFECT_SPECS } from "./st05";
import { ST06_EFFECT_SPECS } from "./st06";
import { ST07_EFFECT_SPECS } from "./st07";
import { ST08_EFFECT_SPECS } from "./st08";
import { GD01_EFFECT_SPECS } from "./gd01";
import { GD02_EFFECT_SPECS } from "./gd02";
import { GD03_EFFECT_SPECS } from "./gd03";
import { GD04_EFFECT_SPECS } from "./gd04";
import { GD05_EFFECT_SPECS } from "./gd05";
import { GD06_EFFECT_SPECS } from "./gd06";
import { GD07_EFFECT_SPECS } from "./gd07";
import { ST09_EFFECT_SPECS } from "./st09";
import { ST10_EFFECT_SPECS } from "./st10";
import { EB01_EFFECT_SPECS } from "./eb01";
import { ST11_EFFECT_SPECS } from "./st11";
import { ST12_EFFECT_SPECS } from "./st12";
import { ST13_EFFECT_SPECS } from "./st13";
import { ST14_EFFECT_SPECS } from "./st14";

export { defaultPredicateResolver, defaultTargetFilterResolver } from "./predicates";
export { DEFERRED_CLAUSES, type DeferredClause } from "./deferred";
export { GD01_EFFECT_SPECS, GD01_CARD_DEFS } from "./gd01";
export { GD02_EFFECT_SPECS, GD02_CARD_DEFS } from "./gd02";
export { GD03_EFFECT_SPECS, GD03_CARD_DEFS } from "./gd03";
export { GD04_EFFECT_SPECS, GD04_CARD_DEFS } from "./gd04";
export { GD05_EFFECT_SPECS, GD05_CARD_DEFS } from "./gd05";
export { GD06_EFFECT_SPECS, GD06_CARD_DEFS } from "./gd06";
export { GD07_EFFECT_SPECS, GD07_CARD_DEFS } from "./gd07";
export { ST09_EFFECT_SPECS, ST09_CARD_DEFS } from "./st09";
export { ST10_EFFECT_SPECS, ST10_CARD_DEFS } from "./st10";
export { EB01_EFFECT_SPECS, EB01_CARD_DEFS } from "./eb01";
export { ST11_EFFECT_SPECS, ST11_CARD_DEFS } from "./st11";
export { ST12_EFFECT_SPECS, ST12_CARD_DEFS } from "./st12";
export { ST13_EFFECT_SPECS, ST13_CARD_DEFS } from "./st13";
export { ST14_EFFECT_SPECS, ST14_CARD_DEFS } from "./st14";
export { ST05_EFFECT_SPECS } from "./st05";
export { ST06_EFFECT_SPECS } from "./st06";
export { ST07_EFFECT_SPECS } from "./st07";
export { ST08_EFFECT_SPECS } from "./st08";
export {
  VALIDATED_DECKS,
  isValidatedDeck,
  validatedDeckList,
  deckListToLegalityItems,
  checkDeckListLegality,
  type ValidatedDeck,
} from "./validatedDecks";

/**
 * Todo EffectSpec real cadastrado até agora (ST01..ST14, GD01..GD06, EB01; GD07 em prévia).
 * Ponto único de agregação pra quem precisa da lista completa sem saber qual
 * carta é de qual produto — servidor (`server/matchStore.ts`), que dispatcha
 * triggers pra qualquer carta em jogo independente do deck de origem.
 */
export const ALL_EFFECT_SPECS: EffectSpec[] = [
  ...ST01_EFFECT_SPECS,
  ...ST02_EFFECT_SPECS,
  ...ST03_EFFECT_SPECS,
  ...ST04_EFFECT_SPECS,
  ...ST05_EFFECT_SPECS,
  ...ST06_EFFECT_SPECS,
  ...ST07_EFFECT_SPECS,
  ...ST08_EFFECT_SPECS,
  ...ST09_EFFECT_SPECS,
  ...ST10_EFFECT_SPECS,
  ...EB01_EFFECT_SPECS,
  ...ST11_EFFECT_SPECS,
  ...ST12_EFFECT_SPECS,
  ...ST13_EFFECT_SPECS,
  ...ST14_EFFECT_SPECS,
  ...GD01_EFFECT_SPECS,
  ...GD02_EFFECT_SPECS,
  ...GD03_EFFECT_SPECS,
  ...GD04_EFFECT_SPECS,
  ...GD05_EFFECT_SPECS,
  ...GD06_EFFECT_SPECS,
  ...GD07_EFFECT_SPECS,
];
