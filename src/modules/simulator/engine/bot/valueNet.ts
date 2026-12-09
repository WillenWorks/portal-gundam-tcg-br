/**
 * Rede de valor em JS puro: MLP pequena (dense → relu … → tanh) avaliada sem TensorFlow, pra rodar barato dentro da
 * busca do bot (centenas de avaliações por decisão) e no navegador. O treino acontece no pipeline (`scripts/train`,
 * tfjs) e exporta os pesos neste formato JSON.
 *
 * Valor em [-1, 1]: chance de vitória do assento cuja visão gerou as features (+1 ganha, -1 perde).
 */

export interface DenseLayer {
  /** pesos linha-major: `w[i * out + j]` liga a entrada i à saída j */
  w: number[] | Float32Array;
  b: number[] | Float32Array;
  inSize: number;
  outSize: number;
  act: "relu" | "tanh" | "linear";
}

export interface ValueNet {
  /** versão do layout das features usado no treino (`FEATURE_SIZE`) — rede de outro layout é recusada */
  featureSize: number;
  layers: DenseLayer[];
  /** metadados do treino (onda, commit, partidas) — só informativo */
  meta?: Record<string, unknown>;
}

export function validateValueNet(net: ValueNet, featureSize: number): void {
  if (net.featureSize !== featureSize) throw new Error(`valueNet: treinada com ${net.featureSize} features, motor produz ${featureSize}`);
  let size = featureSize;
  for (const [i, l] of net.layers.entries()) {
    if (l.inSize !== size) throw new Error(`valueNet: camada ${i} espera ${l.inSize}, recebe ${size}`);
    if (l.w.length !== l.inSize * l.outSize || l.b.length !== l.outSize) throw new Error(`valueNet: camada ${i} com tamanho inconsistente`);
    size = l.outSize;
  }
  if (size !== 1) throw new Error(`valueNet: saída final tem ${size} valores, esperado 1`);
}

export function predictValue(net: ValueNet, features: ArrayLike<number>): number {
  let x: Float32Array = Float32Array.from(features);
  for (const l of net.layers) {
    const y = new Float32Array(l.outSize);
    for (let j = 0; j < l.outSize; j++) y[j] = l.b[j];
    for (let i = 0; i < l.inSize; i++) {
      const xi = x[i];
      if (xi === 0) continue;
      const row = i * l.outSize;
      for (let j = 0; j < l.outSize; j++) y[j] += xi * l.w[row + j];
    }
    if (l.act === "relu") for (let j = 0; j < y.length; j++) y[j] = y[j] > 0 ? y[j] : 0;
    else if (l.act === "tanh") for (let j = 0; j < y.length; j++) y[j] = Math.tanh(y[j]);
    x = y;
  }
  return x[0];
}
