/*
 * Carregador do TensorFlow.js para o pipeline de treino (docs/50, Fase 0 §1).
 *
 * Tenta o backend nativo (`@tensorflow/tfjs-node`, ~5-15x mais rápido) e cai
 * no puro-JS (`@tensorflow/tfjs`, backend `cpu`) se o nativo não estiver
 * instalado. Neste ambiente (Windows sem toolchain C++) o nativo NÃO instala —
 * ver docs/50. Force um backend com `SIM_TRAINER_TF_BACKEND=gpu|node|js`
 * (`gpu` = `@tensorflow/tfjs-node-gpu`, Linux/WSL2 com CUDA 11.2 + cuDNN 8.1).
 * `SIM_TRAINER_TF_DIR=<pasta>` carrega o pacote nativo de uma instalação à parte (fora do lockfile do app).
 */
import { createRequire } from "node:module";
import path from "node:path";
import util from "node:util";

// tfjs-node 4.22 usa helpers de `util` removidos no Node 23+ — repõe antes de carregar o nativo.
for (const [name, fn] of Object.entries({
  isNullOrUndefined: (x) => x === null || x === undefined,
  isArray: Array.isArray,
  isNumber: (x) => typeof x === "number",
  isString: (x) => typeof x === "string",
  isBoolean: (x) => typeof x === "boolean",
  isFunction: (x) => typeof x === "function",
  isObject: (x) => x !== null && typeof x === "object",
})) {
  if (typeof util[name] !== "function") util[name] = fn;
}

const preference = process.env.SIM_TRAINER_TF_BACKEND ?? "auto";

async function load(pkg) {
  const dir = process.env.SIM_TRAINER_TF_DIR;
  return dir ? createRequire(path.join(path.resolve(dir), "package.json"))(pkg) : import(pkg);
}

async function tryNode() {
  const mod = await load("@tensorflow/tfjs-node");
  return { tf: mod.default ?? mod, backend: "tensorflow (native)" };
}

async function tryGpu() {
  const mod = await load("@tensorflow/tfjs-node-gpu");
  return { tf: mod.default ?? mod, backend: "tensorflow (native, GPU)" };
}

async function tryJs() {
  const mod = await import("@tensorflow/tfjs");
  const tf = mod.default ?? mod;
  await tf.setBackend("cpu");
  await tf.ready();
  return { tf, backend: "cpu (pure-js)" };
}

let loaded = null;

export async function loadTf() {
  if (loaded) return loaded;
  if (preference === "gpu") {
    loaded = await tryGpu();
  } else if (preference === "node") {
    loaded = await tryNode();
  } else if (preference === "js") {
    loaded = await tryJs();
  } else {
    try {
      loaded = await tryNode();
    } catch {
      loaded = await tryJs();
    }
  }
  return loaded;
}
