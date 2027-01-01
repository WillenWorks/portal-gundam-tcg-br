/* A carta dentro da imagem de spoiler, pelos pixels — sem IA.
 *
 * A Bandai revela a carta num banner (pacote à esquerda, carta à direita) ou num quadro do vídeo de apresentação. No
 * catálogo e na home a imagem precisa ser só a carta: o banner inteiro aparecia cortado no meio. E a cor da moldura,
 * que a IA confundia (vermelho e branco viravam roxo), dá para medir na caixa de Lv./custo.
 *
 * O recorte só vale se a moldura tiver uma cor do jogo no lugar esperado: layout novo da Bandai não gera recorte
 * errado, fica a imagem inteira (ou a caixa apontada pela IA, com a mesma conferência). */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

/** Retângulo da carta em fração da imagem (0–1). */
export type CardBox = { left: number; top: number; width: number; height: number };
export type FrameColor = "Blue" | "Green" | "Red" | "White" | "Purple";

const CARD_ASPECT = 63 / 88;
const px = (w: number, h: number, left: number, top: number, width: number, height: number) => ({
  aspect: w / h,
  box: { left: left / w, top: top / h, width: width / w, height: height / h },
});
/** Layouts oficiais conhecidos. O 1º cobre os banners diários; os outros são quadros do vídeo "Link Station". */
const LAYOUTS: Array<{ aspect: number; box: CardBox }> = [
  px(1040, 720, 533, 92, 393, 550),
  px(1178, 655, 67, 116, 342, 479),
  px(1175, 671, 66, 127, 342, 478),
  px(1167, 662, 57, 120, 343, 479),
];
const ASPECT_TOLERANCE = 0.004;
/** raio do canto da carta impressa, em fração da largura */
const CORNER_RADIUS = 0.045;
const CROP_SUFFIX = "-carta.webp";

/** matiz (graus) da moldura de cada cor, medido nas cartas oficiais: azul 200, verde 100, vermelho 330, roxo 270 */
const HUES: Array<{ color: FrameColor; from: number; to: number }> = [
  { color: "Green", from: 75, to: 140 },
  { color: "Blue", from: 185, to: 230 },
  { color: "Purple", from: 250, to: 292 },
  { color: "Red", from: 312, to: 352 },
];

const toPixels = (box: CardBox, w: number, h: number) => {
  const left = Math.max(0, Math.round(box.left * w));
  const top = Math.max(0, Math.round(box.top * h));
  return { left, top, width: Math.min(w - left, Math.round(box.width * w)), height: Math.min(h - top, Math.round(box.height * h)) };
};

/** Cor da moldura pela caixa de Lv./custo (canto superior esquerdo). `null` = não parece uma carta ali. */
export async function frameColorAt(image: Buffer, box: CardBox): Promise<FrameColor | null> {
  const { width: w = 0, height: h = 0 } = await sharp(image).metadata();
  const card = toPixels(box, w, h);
  const region = {
    left: card.left + Math.round(card.width * 0.03),
    top: card.top + Math.round(card.height * 0.035),
    width: Math.max(1, Math.round(card.width * 0.12)),
    height: Math.max(1, Math.round(card.height * 0.13)),
  };
  if (region.left + region.width > w || region.top + region.height > h) return null;
  const { data, info } = await sharp(image).extract(region).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const counts = new Map<FrameColor, number>();
  let light = 0;
  const total = info.width * info.height;
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const delta = max - Math.min(r, g, b);
    const saturation = max ? delta / max : 0;
    if (saturation < 0.15) {
      if (max > 110) light += 1;
      continue;
    }
    if (saturation < 0.3 || max < 70) continue;
    const raw = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    const hue = (raw * 60 + 360) % 360;
    const match = HUES.find((range) => hue >= range.from && hue <= range.to);
    if (match) counts.set(match.color, (counts.get(match.color) ?? 0) + 1);
  }
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (top && top[1] / total >= 0.3) return top[0];
  // moldura branca: a caixa inteira é clara e sem cor (os números são cinza)
  return light / total >= 0.85 ? "White" : null;
}

const plausible = (box: CardBox, w: number, h: number) => {
  const aspect = (box.width * w) / (box.height * h);
  const inside = box.left >= 0 && box.top >= 0 && box.left + box.width <= 1.005 && box.top + box.height <= 1.005;
  return inside && box.width >= 0.12 && Math.abs(aspect / CARD_ASPECT - 1) < 0.07;
};

async function cutCard(image: Buffer, box: CardBox, w: number, h: number): Promise<Buffer> {
  const area = toPixels(box, w, h);
  const radius = Math.round(area.width * CORNER_RADIUS);
  const mask = Buffer.from(`<svg width="${area.width}" height="${area.height}"><rect width="100%" height="100%" rx="${radius}" ry="${radius}"/></svg>`);
  return sharp(image).extract(area).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).webp({ quality: 90 }).toBuffer();
}

export type SpoilerCardImage = {
  /** a carta recortada (WebP); `null` quando a imagem já é a carta ou não deu para achar a carta nela */
  crop: Buffer | null;
  color: FrameColor | null;
};

/** Acha a carta na imagem e mede a cor da moldura. `aiBox` é a posição apontada pela IA, para layout desconhecido. */
export async function readSpoilerCardImage(image: Buffer, aiBox?: CardBox | null): Promise<SpoilerCardImage> {
  const { width: w, height: h } = await sharp(image).metadata();
  if (!w || !h) return { crop: null, color: null };
  const whole = { left: 0, top: 0, width: 1, height: 1 };
  if (Math.abs(w / h / CARD_ASPECT - 1) < 0.07) return { crop: null, color: await frameColorAt(image, whole) };
  const candidates = [...LAYOUTS.filter((l) => Math.abs(l.aspect - w / h) < ASPECT_TOLERANCE).map((l) => l.box), ...(aiBox && plausible(aiBox, w, h) ? [aiBox] : [])];
  for (const box of candidates) {
    const color = await frameColorAt(image, box);
    if (color) return { crop: await cutCard(image, box, w, h), color };
  }
  return { crop: null, color: null };
}

/** `cardBox` da IA ([ymin, xmin, ymax, xmax], 0–1000) → fração da imagem. */
export function parseAiCardBox(value: unknown): CardBox | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000)) return null;
  const [top, left, bottom, right] = value.map((n) => (n as number) / 1000);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

const cropUrlOf = (imageUrl: string) => imageUrl.replace(/\.[a-z]+$/i, CROP_SUFFIX);
export const isCardCrop = (imageUrl: string) => imageUrl.endsWith(CROP_SUFFIX);

/** Grava o recorte ao lado do original e devolve o link dele. */
export async function saveCardCrop(uploadRoot: string, imageUrl: string, crop: Buffer): Promise<string> {
  const url = cropUrlOf(imageUrl);
  await fs.promises.writeFile(path.join(uploadRoot, url.replace(/^\/uploads\//, "")), crop);
  return url;
}

/** Imagem da carta para o catálogo: o recorte, se existir; senão a imagem capturada. */
export function catalogImageUrl(uploadRoot: string, imageUrl: string): string {
  if (!imageUrl.startsWith("/uploads/spoilers/") || isCardCrop(imageUrl)) return imageUrl;
  const url = cropUrlOf(imageUrl);
  return fs.existsSync(path.join(uploadRoot, url.replace(/^\/uploads\//, ""))) ? url : imageUrl;
}
