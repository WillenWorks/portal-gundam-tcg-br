import type { CardDef } from "../types";

/**
 * Mulligan pela progressão de turnos (leitura do dono do projeto, 07/12): o mulligan existe pra renovar uma mão sem
 * condição de jogo. A mão boa dá uma sequência de jogadas nos primeiros turnos (Units de nível 2–3, algum Command);
 * uma mão de mid/late com uma Unit só no early (mesmo <Blocker>) depende de comprar bem e é ruim. Quem vai em 2º tem o
 * EX Resource, que adianta a curva em 1 turno — mas gastá-lo cedo à toa tem custo.
 *
 * Planeja os turnos 1–4 só com a mão (as compras são desconhecidas): a cada turno, `t` recursos (+ o EX de quem vai
 * em 2º, enquanto não for gasto; o EX conta pro nível e sai do jogo ao pagar), e acha a melhor sequência de jogadas.
 * A nota pesa mais os turnos 2 e 3.
 */

const TURN_WEIGHTS = [0.8, 1.2, 1.1, 0.8];
const MAX_TURN_VALUE = 1.5;
/** gastar o EX cedo: só compensa se a jogada for claramente melhor (07/12: "desde que não gaste rapidamente o EX") */
const EX_SPEND_PENALTY = 0.25;

/**
 * nota mínima pra ficar com a mão. Calibração (07/12, 10.800 mãos dos 27 decks GD01): 2,4 mantém 78% (a regra antiga,
 * "tem Unit de nível ≤ 2", mantinha 54%). Normal com esta regra × Normal com a antiga, 2.915 partidas pareadas: 48,8%
 * (2,4) e 49,7% (2,6), controle 49,9% — neutro em força; fica pela leitura de jogo (mão com sequência de turnos).
 */
export const MULLIGAN_KEEP_THRESHOLD = 2.4;

function playValue(def: CardDef): number {
  switch (def.cardType) {
    case "UNIT":
      return 1 + 0.05 * (def.cost ?? 0);
    case "PILOT":
      return 0.5;
    case "BASE":
      return 0.6;
    case "COMMAND":
      return 0.4;
    default:
      return 0;
  }
}

export interface MulliganCurve {
  score: number;
  /** valor jogado em cada turno 1–4 */
  perTurn: number[];
}

export function handCurve(hand: readonly CardDef[], goingSecond: boolean): MulliganCurve {
  // busca completa (≤ 5^5 × 5 combinações, 1× por partida): cada carta vai para um turno 1–4 ou fica na mão, e o EX
  // (de quem vai em 2º) é gasto num turno 1–4 ou guardado. A gulosa turno a turno gastava o EX no turno 1 e perdia o 2.
  const n = hand.length;
  const assign = new Array<number>(n).fill(0);
  let best: MulliganCurve = { score: 0, perTurn: [0, 0, 0, 0] };
  const exChoices = goingSecond ? [0, 1, 2, 3, 4] : [0]; // 0 = não gasta
  const evaluate = (exTurn: number) => {
    const perTurn: number[] = [];
    let unpaired = 0;
    for (let t = 1; t <= 4; t++) {
      let cost = 0;
      let maxLevel = 0;
      let value = 0;
      let units = 0;
      let pilots = 0;
      for (let k = 0; k < n; k++) {
        if (assign[k] !== t) continue;
        const def = hand[k];
        cost += def.cost ?? 0;
        maxLevel = Math.max(maxLevel, def.level ?? 0);
        value += playValue(def);
        if (def.cardType === "UNIT") units++;
        if (def.cardType === "PILOT") pilots++;
      }
      const exPresent = goingSecond && (exTurn === 0 || exTurn >= t);
      // o EX conta pro nível enquanto está na área de recursos; ao pagar, sai do jogo
      if (cost > t + (exTurn === t ? 1 : 0) || maxLevel > t + (exPresent ? 1 : 0)) return null;
      // cada Piloto precisa de uma Unit sem par (as Units do turno entram antes)
      if (pilots > unpaired + units) return null;
      unpaired += units - pilots;
      perTurn.push(Math.min(MAX_TURN_VALUE, value) - (exTurn === t ? EX_SPEND_PENALTY : 0));
    }
    return { score: perTurn.reduce((s, v, k) => s + v * TURN_WEIGHTS[k], 0), perTurn };
  };
  const total = 5 ** n;
  for (let code = 0; code < total; code++) {
    let c = code;
    for (let k = 0; k < n; k++) {
      assign[k] = c % 5;
      c = Math.floor(c / 5);
    }
    for (const exTurn of exChoices) {
      const r = evaluate(exTurn);
      if (r && r.score > best.score) best = r;
    }
  }
  return best;
}

/** true = fica com a mão */
export function keepHand(hand: readonly CardDef[], goingSecond: boolean): boolean {
  return handCurve(hand, goingSecond).score >= MULLIGAN_KEEP_THRESHOLD;
}
