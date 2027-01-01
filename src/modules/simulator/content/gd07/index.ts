import type { CardDef } from "../../engine/types";
import type { EffectSpec } from "../../engine/effectSpec";
import { UNITS_BLUE } from "./unitsBlue";
import { UNITS_GREEN } from "./unitsGreen";
import { UNITS_RED } from "./unitsRed";
import { UNITS_PURPLE } from "./unitsPurple";
import { UNITS_WHITE } from "./unitsWhite";
import { PILOTS } from "./pilots";
import { COMMANDS } from "./commands";
import { BASES } from "./bases";
import { GD07_W14A_EFFECT_SPECS } from "./effectsW14a";
import { GD07_W14B_EFFECT_SPECS } from "./effectsW14b";

/**
 * Booster GD07 (Blazing Fist, lançamento 29/01/2027) — PRÉVIA: só as cartas já reveladas nos spoilers oficiais
 * (texto em `data/gcg-official-cards.json` com `preview: true`). Quando a lista oficial sair, o
 * `scripts/gundam-fetch-official-set.mjs` troca o texto e os testes de cláusula apontam o que mudou.
 */
export const GD07_CARD_DEFS: Record<string, CardDef> = {
  ...UNITS_BLUE,
  ...UNITS_GREEN,
  ...UNITS_RED,
  ...UNITS_PURPLE,
  ...UNITS_WHITE,
  ...PILOTS,
  ...COMMANDS,
  ...BASES,
};

/** Booster GD07 — EffectSpecs (W14a até 20/12/2026, W14b até 31/12/2026; prévia). */
export const GD07_EFFECT_SPECS: EffectSpec[] = [...GD07_W14A_EFFECT_SPECS, ...GD07_W14B_EFFECT_SPECS];
