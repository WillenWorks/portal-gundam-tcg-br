import { describe, expect, it } from "vitest";
import { runSelfPlay, randomLegal } from "./selfPlay";
import { checkLegalMenu, legalMenuFor } from "./legalMenu";
import { decisionVisibilityGaps, findViewLeaks } from "./viewLeaks";
import { eventsSinceFor, viewStateFor } from "./viewState";
import { createRng } from "./rng";
import type { GameState, PlayerId } from "./types";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../content";
import { heuristicPolicy } from "./bot/heuristicPolicy";
import { buildRandomDeck } from "./__testkit__/randomDeck";

const resolvers = { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver };

/** a cada estado: o menu bate com o motor, nada oculto vaza e a decisão mostra o que oferece */
function checkState(state: GameState, seat: PlayerId): string | null {
  const menu = checkLegalMenu(state, seat, ALL_EFFECT_SPECS, resolvers);
  if (menu) return `menu: ${menu}`;
  for (const viewer of ["A", "B"] as const) {
    const view = viewStateFor(state, viewer);
    const legalMenu = legalMenuFor(state, viewer, ALL_EFFECT_SPECS, resolvers);
    const leak = findViewLeaks(state, viewer, { view, legalMenu, eventsSince: eventsSinceFor(state, Math.max(0, state.eventLog.length - 60), viewer) })[0];
    if (leak) return `vazamento para ${viewer}: ${leak.path}`;
    const gap = decisionVisibilityGaps(state, view)[0];
    if (gap) return `decisão de ${viewer}: ${gap}`;
  }
  return null;
}

/**
 * Partidas com decks aleatórios de todas as coleções (amostra curta no CI; a rodada longa é
 * `node scripts/gundam-fuzz.mjs --random=2000 --menu --leaks`). As duas primeiras sementes de cada foco usam o bot
 * aleatório, que explora jogadas que ninguém faria.
 */
describe("decks aleatórios — o motor não quebra, não trava e não oferece jogada errada", () => {
  it.each(["GD07", "GD06", "EB01", "ST13", "GD02", "GD05"])("foco %s", (focus) => {
    for (let i = 0; i < 4; i++) {
      const seed = 7000 + i;
      const rng = createRng(seed);
      const policy = () => (i < 2 ? randomLegal : heuristicPolicy({ level: "normal" }));
      const result = runSelfPlay({
        deckA: buildRandomDeck(rng, focus),
        deckB: buildRandomDeck(rng, focus),
        seed,
        maxTurns: 150,
        specs: ALL_EFFECT_SPECS,
        ...resolvers,
        policyA: policy(),
        policyB: policy(),
        checkState,
      });
      expect({ seed, crashed: result.crashed ?? null, illegal: result.illegalState ?? null, terminou: result.winner !== null }).toEqual({
        seed,
        crashed: null,
        illegal: null,
        terminou: true,
      });
    }
  }, 60_000);
});
