/* Post avulso da Academia: "Rating e curva" (texto do instrutor, revisado, com os números das listas de torneio).
 *
 * Refaz o post pendente da Academia "Tamanho do Deck Principal" (o tema ficou raso; o instrutor mandou um texto
 * complementar) e deixa tudo aprovado no horário que a agenda já tinha:
 *  - carrossel de 9 slides (regra, curva, gráficos, arquétipos, probabilidade, dicas do instrutor, simulador);
 *  - 2 stories (novo artigo no site + chamada para o simulador) que saem junto com o carrossel;
 *  - Reel de dados (chance de abrir com a carta), como post à parte no fim do mesmo dia;
 *  - artigo completo no site, com os gráficos e a nota do instrutor em destaque.
 * Números: scripts/posts-avulsos/curva-estatisticas.ts, rodado em 14/12/2026 (8.544 listas completas do Veda System).
 * Pode rodar de novo: acha o post pelo título (antigo ou novo) e o artigo pelo slug, e só atualiza. */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PostStatus, PostType, SocialPostStatus, SocialPostType, UserRole, PrismaClient } from "@prisma/client";
import {
  articleWideCoverHtml,
  escapeHtml,
  instructorNoteSlideHtml,
  renderArticleStory,
  renderSlides,
  slideDocument,
  REEL_HEIGHT,
  REEL_WIDTH,
  WIDE_COVER_HEIGHT,
  WIDE_COVER_WIDTH,
} from "../../server/services/socialSlides.ts";
import { renderDataReel, type DataReelInput } from "../../server/services/dataReel.ts";
import { captionProblems, socialPublicAppUrl, withHashtags } from "../../server/services/socialPublisherService.ts";
import { instagramShortLink } from "../../server/routes/instagramLinkRoutes.ts";

const prisma = new PrismaClient();

const OLD_TITLE = "Tamanho do Deck Principal";
const TITLE = "Rating e curva: quantas cópias de cada carta?";
const ARTICLE_TITLE = "Rating e curva: quantas cópias de cada carta colocar no deck?";
const SLUG = "rating-e-curva-quantas-copias-de-cada-carta";
const HASHTAGS = ["RegrasGundam", "GundamCardGame", "GundamBrasil", "TCGBrasil", "AnaheimHub"];
/** Reel no fim da tarde do mesmo dia do carrossel (19h de Brasília) */
const REEL_AT = new Date("2026-12-15T22:00:00Z");
const SIMULADOR = "anaheimhub.com/simulador";

// ---------- números (curva-estatisticas.ts, 14/12/2026) ----------

const N_LISTAS = "8.544";
/** cartas por nível, média por lista: todas as temporadas e a atual (GD06) */
const CURVA_GERAL = [0.83, 8.97, 12.14, 15.83, 5.67, 2.93, 3.63];
const CURVA_GD06 = [1.63, 7.18, 11.2, 14.09, 7.41, 3.25, 5.25];
const NIVEIS = ["1", "2", "3", "4", "5", "6", "7+"];
/** cópias das linhas de Unidade por faixa de nível (% das linhas) */
const COPIAS = [
  { faixa: "Nível 1–3", linhas: "33.110", p: [2.3, 12.1, 14.1, 71.4] },
  { faixa: "Nível 4–5", linhas: "27.374", p: [6.2, 23.2, 23.5, 47.1] },
  { faixa: "Nível 6+", linhas: "16.775", p: [11, 25, 25.4, 38.5] },
];
/** arquétipos da GD06: cartas de nível 1–3 e 6+ por lista (média) */
const ARQUETIPOS: Array<[string, number, string, string]> = [
  ["Char's Zaku Ⅱ", 83, "34,5", "2,6"],
  ["Nu Gundam", 181, "23,5", "4,9"],
  ["Shining Gundam", 361, "19,3", "9,4"],
  ["Strike Freedom Gundam", 410, "16,9", "8,2"],
  ["ZZ Gundam", 131, "20,1", "11,2"],
  ["Sazabi", 185, "14,2", "14,3"],
];
/** chance (%) de ter ao menos 1 cópia: mão de 5, com um mulligan, nas 15 primeiras cartas; todas as cópias nos escudos */
const PROB: Array<[string, string, string, string, string]> = [
  ["4 cópias", "35%", "58%", "77%", "0,01%"],
  ["3 cópias", "28%", "48%", "67%", "0,1%"],
  ["2 cópias", "19%", "35%", "51%", "1,2%"],
  ["1 cópia", "10%", "19%", "30%", "12%"],
];

// ---------- textos ----------

/** texto do instrutor como chegou (fica guardado no post, como na Mesa do instrutor) */
const INSTRUCTOR_DRAFT = `Agora quando a questão é rating (quantidade de cópias de uma carta), e curva de custo, aí a coisa muda de figura. Escolher bem a quantidade de cartas e linha de custos faz a diferença na hora de jogar, pois define quais cartas queremos ver no início do jogo, e como responder determinadas situações. Hoje vamos falar sobre essas escolhas. No Gundam, assim como em outros TCGs, temos um limite de cópias de cartas (Salvo banlists e restrições) para colocar dentro do limite de 50 cartas. Cada carta pode ter até 4 cópias da mesma carta. Isso significa que podemos ter 4x Wing Gundam Zero no deck, mas não quer dizer que só podemos usar essa quatro cópias. Entendam, nos cards existem os códigos no canto superior esquerdo, então podemos ter várias versões da mesma unidade (como hoje temos em torno de cinco versões do velho vovô RX-78), então podemos ter as 4 cópias de cada versão, cuidando para não ultrapassar esse número baseado no código. O mesmo vale para os outros tipos de cartas. Dito isto, é necessários entendermos também que as cartas tem custo para serem jogadas, e níveis que determinam em que momentos podem ser jogadas. Isso gera o que chamamos de "curva de jogo", muito comum no TCG Magic the Gathering, por conta do cálculo da curva de mana (gasto x custo). Um exemplo claro é quando temos uma unidade de nível alto como Silver Bullet (level 5), mas seu custo é 3. Vale o pensamento, se imediatamente no momento que temos 5 recursos, devemos baixar a unidade pagando 3, sendo que temos outros dois LFriths e um Guntank (custo 2 e custo 1 respectivamente) na mão? A resposta, no entanto, é que depende da situação de jogo que estamos. Não é segredo que existem linhas de jogo óbvias para alguns tipos de decks, como os mais agressivos como Zeon Rush, onde você baixa o máximo de unidades de custo baixo nos primeiros turnos para controlar a mesa, preparando para unidades mais pesadas que trazem benefícios maiores. Porém, as vezes não temos disponível todas as cartas. E aí que o rating importa. A quantidade de cartas e cópias interfere na estatística de draw, mão inicial e chance de ver a carta logo. Neste caso, temos que garantir que, caso a mão inicial não seja a ideal, consigamos reaver as cartas chave o mais breve possível. Além disso, temos que ter planos alternativos para cartas que, caso venham a ficar no shield, diminuindo seu acesso, outras possam agir de maneira semelhante para trazer a melhor chance de vitória possível. Então não é raro vermos três ou quatro unidades que tem efeitos ou condicionais semelhantes, sendo usados ao número máximo de cópias para ve-las o mais cedo possível. Mas e quanto as unidades de alto valor? Significa que ter quatro cópias delas é o mesmo que ver elas mais cedo? Talvez cedo até demais. Existe a chance de termos uma mão inicial repleta de cartas de alto custo, o que impede o jogo de certa forma. Não raro vermos que cartas chave de alto custo tem, em sua maioria, seu rating diminuído para duas ou três cópias. O suficiente para não termos chance de iniciarmos com elas na mão inicial, mas sem chances de jamais ve-los ou que caiam nos shields, ainda mais se considerarmos que num deck de 50 cartas, temos em média duas ou três unidades de custo alto com rating entre duas ou três cópias no deck. Claro, sempre existem exceções. Sempre considere o arquétipo, a sinergia, as vantagens que as cartas trazem para a estratégia. Para sanar dúvidas, sempre teste seu deck embaralhando e reembaralhando, tirando as mãos iniciais e fazendo partidas simuladas rápidas, para entender como a curva interfere. E como sempre, a Anaheim Hub tem um simulador preprarado para você testar e aprender mais a filtrar e pilotar seu deck favorito.`;

/** texto do instrutor revisado (nota em destaque no artigo e slide "Dicas do instrutor") */
const INSTRUCTOR_TEXT = `Rating (quantas cópias de cada carta) e curva (nível e custo) decidem o que você vê nos primeiros turnos e como responde à mesa.
• O limite é de 4 cópias por código de carta. Versões diferentes da mesma unidade, como os vários RX-78, contam separado.
• Carta que você precisa ver cedo merece as 4 cópias. Decks agressivos usam várias unidades baratas com papel parecido, todas no máximo, para nunca ficar sem jogada.
• Carta cara e decisiva costuma ficar com 2 ou 3 cópias: aparece na partida sem entupir a mão inicial.
• Tenha um plano B: se a peça-chave cair nos escudos, outra carta precisa cumprir o papel dela.
• Nível alto nem sempre é custo alto. Com 5 recursos, Silver Bullet (nível 5, custo 3) disputa a vez com duas Lfrith e um Guntank. Depende da mesa.
• Na dúvida, teste: embaralhe, tire mãos iniciais e jogue partidas rápidas no simulador.`;

/** versão curta da nota para o slide de caderno (o slide corta em ~900 caracteres; a nota inteira vai no artigo) */
const INSTRUCTOR_SLIDE = `Rating e curva decidem o que você vê nos primeiros turnos.
• Até 4 cópias por código: os vários RX-78 contam separado.
• Carta que precisa aparecer cedo merece as 4 cópias.
• Carta cara e decisiva costuma ficar com 2 ou 3 cópias: aparece sem entupir a mão inicial.
• Tenha plano B para a peça-chave que cair nos escudos.
• Nível alto nem sempre é custo alto: Silver Bullet (nível 5, custo 3) ou duas Lfrith e um Guntank? Depende da mesa.
• Na dúvida, embaralhe e teste no simulador.`;

function caption(link: string): string {
  const body = `🎓 ACADEMIA: 4 cópias de tudo? Nem sempre.

O deck principal tem exatamente 50 cartas, essa é a regra. Mas o que decide partida é a escolha de cada uma delas: o rating (quantas cópias de cada carta) e a curva (nível e custo).

Olhamos ${N_LISTAS} listas de torneio no Anaheim Hub:
• Unidades de nível 1 a 3 usam 4 cópias em 71% das listas
• Nas de nível 6 ou mais, só 39%. As outras 61% ficam entre 1 e 3 cópias
• A lista média tem 22 cartas de nível 1 a 3 e menos de 7 de nível 6+

Por quê? Uma carta com 4 cópias está na mão inicial em 35% das partidas; com 2 cópias, em 19%. A barata você quer ver cedo. A cara, nem tanto: três dela na mão de abertura travam o começo.

No carrossel: a regra das 4 cópias por código, o dilema do Silver Bullet, a curva dos arquétipos do meta e as dicas do nosso instrutor.

🎮 Agora teste a SUA curva: monte o deck no Anaheim Hub, simule mãos iniciais e jogue contra o Zero System no simulador: ${SIMULADOR}

E você, quantas cópias do seu finalizador usa? Conta aqui 👇

📖 Leia completo em ${link} (link na bio)`;
  return withHashtags(body, HASHTAGS);
}

function reelCaption(link: string): string {
  const body = `🎲 Qual a chance de abrir a partida com aquela carta?

Deck de 50, mão inicial de 5:
• 4 cópias: 35% (58% se você fizer o mulligan para procurá-la)
• 3 cópias: 28%
• 2 cópias: 19%
• 1 cópia: 10%

É por isso que, em ${N_LISTAS} listas de torneio, as unidades baratas quase sempre usam 4 cópias e as cartas caras e decisivas muitas vezes ficam com 2 ou 3.

🎮 Quer sentir isso na prática? Tire mãos iniciais e jogue contra o Zero System no simulador do Anaheim Hub: ${SIMULADOR}

📖 Rating e curva, com gráficos e as dicas do instrutor: ${link} (link na bio)`;
  return withHashtags(body, HASHTAGS);
}

// ---------- slides (1080x1350, visual de manual técnico da Academia) ----------

const ACCENT = "#4ade80";
const CSS = `
  .main { justify-content: center; }
  .sec { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 22px; color: #4ade80; letter-spacing: 0.2em; text-transform: uppercase; }
  .h { font-size: 58px; font-weight: 900; line-height: 1.05; text-transform: uppercase; margin-top: 10px; }
  .sub { font-size: 27px; color: #94a3b8; margin-top: 14px; line-height: 1.4; }
  .txt { font-size: 29px; line-height: 1.45; color: #e2e8f0; margin-top: 22px; }
  .txt b { color: #facc15; }
  .box { margin-top: 24px; border-left: 6px solid #4ade80; padding: 18px 26px; background: rgba(74,222,128,0.07); font-size: 28px; line-height: 1.45; }
  .box .q { font-size: 17px; letter-spacing: 0.18em; text-transform: uppercase; color: #4ade80; margin-bottom: 8px; }
  table.spec { width: 100%; border-collapse: collapse; margin-top: 26px; font-size: 25px; }
  table.spec td, table.spec th { border: 1px solid rgba(148,163,184,0.25); padding: 12px 16px; text-align: left; }
  table.spec th { font-size: 15px; letter-spacing: 0.14em; text-transform: uppercase; color: #94a3b8; background: rgba(74,222,128,0.06); }
  table.spec td.n { text-align: right; font-weight: 800; color: #facc15; white-space: nowrap; }
  .note { margin-top: 18px; font-size: 19px; color: #64748b; line-height: 1.4; }
  .bars { display: flex; align-items: flex-end; gap: 22px; height: 520px; margin-top: 34px; padding: 0 8px; border-bottom: 2px solid rgba(148,163,184,0.4); }
  .bars .g { flex: 1; display: flex; align-items: flex-end; justify-content: center; gap: 6px; height: 100%; position: relative; }
  .bars .b { width: 44%; position: relative; border-radius: 4px 4px 0 0; }
  .bars .b span { position: absolute; top: -34px; left: 50%; transform: translateX(-50%); font-size: 20px; font-weight: 800; white-space: nowrap; }
  .xl { display: flex; gap: 22px; padding: 10px 8px 0; }
  .xl div { flex: 1; text-align: center; font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 24px; color: #cbd5e1; }
  .leg { display: flex; gap: 30px; margin-top: 18px; font-size: 22px; color: #cbd5e1; }
  .leg i { display: inline-block; width: 20px; height: 20px; border-radius: 4px; margin-right: 10px; vertical-align: -3px; }
  .stack { margin-top: 34px; display: flex; flex-direction: column; gap: 30px; }
  .stack .lbl { font-size: 28px; font-weight: 800; display: flex; justify-content: space-between; }
  .stack .lbl small { font-size: 18px; color: #64748b; font-weight: 600; }
  .stack .row { display: flex; height: 70px; margin-top: 10px; border-radius: 6px; overflow: hidden; }
  .stack .row div { display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 800; color: #020617; }
  .cards { display: flex; gap: 22px; margin-top: 26px; align-items: flex-end; }
  .cards figure { flex: 1; text-align: center; }
  .cards img { width: 100%; border-radius: 12px; border: 2px solid rgba(255,255,255,0.15); box-shadow: 0 18px 36px rgba(0,0,0,0.6); }
  .cards figcaption { font-size: 20px; color: #cbd5e1; margin-top: 10px; font-weight: 700; }
  .cards figcaption b { color: #facc15; }
  .big { font-size: 120px; font-weight: 900; line-height: 1; color: #4ade80; }
  .steps { display: flex; flex-direction: column; gap: 18px; margin-top: 30px; }
  .step { display: flex; gap: 22px; align-items: flex-start; background: rgba(15,23,42,0.85); border: 1px solid rgba(74,222,128,0.35); border-radius: 10px; padding: 22px 26px; }
  .step .n { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 40px; font-weight: 900; color: #4ade80; line-height: 1; }
  .step .t { font-size: 30px; font-weight: 800; }
  .step .d { font-size: 22px; color: #94a3b8; margin-top: 6px; line-height: 1.35; }
  .url { margin-top: 30px; text-align: center; font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 46px; font-weight: 900; color: #020617; background: #4ade80; padding: 22px; border-radius: 10px; }`;

const SIM_CTA = `Teste sua curva no simulador: ${SIMULADOR}`;
const slide = (body: string, pager: string, cta = SIM_CTA) => slideDocument({ badge: "ACADEMIA", accent: ACCENT, css: CSS, body, pager, cta });

type CardImg = { code: string; name: string; imageUrl: string | null };

function cardFigure(c: CardImg | undefined, label: string): string {
  if (!c) return "";
  const img = c.imageUrl && /^https:\/\//.test(c.imageUrl) ? `<img src="${escapeHtml(c.imageUrl)}" alt="${escapeHtml(c.name)}" />` : `<div style="height:300px;border:2px dashed #334155;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;color:#4ade80;">${escapeHtml(c.code)}</div>`;
  return `<figure>${img}<figcaption>${label}</figcaption></figure>`;
}

function curveBars(): string {
  const max = Math.max(...CURVA_GERAL, ...CURVA_GD06);
  const fmt = (v: number) => v.toFixed(1).replace(".", ",");
  const groups = NIVEIS.map(
    (_, i) => `<div class="g">
      <div class="b" style="height:${(CURVA_GERAL[i] / max) * 92}%;background:#38bdf8;"><span style="color:#7dd3fc;">${fmt(CURVA_GERAL[i])}</span></div>
      <div class="b" style="height:${(CURVA_GD06[i] / max) * 92}%;background:#4ade80;"><span style="color:#86efac;top:-60px;">${fmt(CURVA_GD06[i])}</span></div>
    </div>`,
  );
  return `<div class="bars">${groups.join("")}</div><div class="xl">${NIVEIS.map((n) => `<div>Nv ${n}</div>`).join("")}</div>
    <div class="leg"><span><i style="background:#38bdf8"></i>Todas as coleções (${N_LISTAS} listas)</span><span><i style="background:#4ade80"></i>GD06 (1.674 listas)</span></div>`;
}

function copiesStack(): string {
  const colors = ["#94a3b8", "#fb923c", "#facc15", "#4ade80"];
  const rows = COPIAS.map((c) => {
    const parts = c.p
      .map((v, i) => `<div style="width:${v}%;background:${colors[i]};">${v >= 9 ? `${Math.round(v)}%` : ""}</div>`)
      .join("");
    return `<div><div class="lbl">${c.faixa}<small>${c.linhas} linhas de Unidade</small></div><div class="row">${parts}</div></div>`;
  }).join("");
  return `<div class="stack">${rows}</div>
    <div class="leg">${["1 cópia", "2 cópias", "3 cópias", "4 cópias"].map((l, i) => `<span><i style="background:${colors[i]}"></i>${l}</span>`).join("")}</div>`;
}

function buildSlides(cards: Record<string, CardImg>): string[] {
  const total = 9;
  const p = (i: number) => `${i}/${total}`;
  const gundams = ["GD01-001", "GD01-013", "GD04-001", "GD04-008", "ST01-001"];
  return [
    // 1. capa
    slide(
      `<div class="sec">Academia · Construção de deck</div>
      <div class="h" style="font-size:84px;">Rating e curva</div>
      <div class="sub" style="font-size:36px;color:#e2e8f0;">Quantas cópias de cada carta colocar nas suas 50?</div>
      <div class="cards" style="margin-top:40px;">${cardFigure(cards["GD01-008"], "Guntank · <b>custo 1</b>")}${cardFigure(cards["GD01-086"], "Gundam Lfrith · <b>custo 2</b>")}${cardFigure(cards["GD04-068"], "Silver Bullet · <b>nível 5</b>")}</div>
      <div class="note" style="font-size:24px;color:#94a3b8;">Com os números de ${N_LISTAS} listas de torneio. Arraste ➜</div>`,
      p(1),
      "Regra, estatística e as dicas do nosso instrutor",
    ),
    // 2. regra das 4 cópias por código
    slide(
      `<div class="sec">01 · A regra</div>
      <div class="h">50 cartas, até 4 por código</div>
      <div class="txt">O deck principal tem <b>exatamente 50 cartas</b>. Cada carta entra com <b>até 4 cópias</b>, contadas pelo <b>código</b> no canto da carta, não pelo nome (salvo banlist e restrições).</div>
      <table class="spec"><tr><th>Código</th><th>Carta</th><th>Máximo</th></tr>${gundams
        .map((c) => `<tr><td style="font-family:monospace;">${c}</td><td>Gundam (RX-78-2)</td><td class="n">4x</td></tr>`)
        .join("")}</table>
      <div class="note">São 5 versões do velho RX-78 com códigos diferentes: dá para ter 4 de cada uma. O mesmo vale para Pilotos, Comandos e Bases.</div>`,
      p(2),
    ),
    // 3. nível x custo
    slide(
      `<div class="sec">02 · Nível × custo</div>
      <div class="h" style="font-size:50px;">Nível diz quando. Custo diz quanto.</div>
      <div class="txt"><b>Nível</b>: quantos recursos você precisa ter em jogo. <b>Custo</b>: quantos você gasta para jogar. Com 5 recursos, qual linha?</div>
      <div class="cards" style="margin-top:20px;">${cardFigure(cards["GD04-068"], "Silver Bullet<br/>nível 5 · <b>custo 3</b>")}${cardFigure(cards["GD01-086"], "Gundam Lfrith<br/>nível 3 · <b>custo 2</b>")}${cardFigure(cards["GD01-008"], "Guntank<br/>nível 2 · <b>custo 1</b>")}</div>
      <div class="box"><div class="q">Resposta do instrutor</div>Depende da mesa. Silver Bullet + 1 Lfrith gasta os 5; 2 Lfrith + Guntank também, com 3 corpos em jogo.</div>`,
      p(3),
    ),
    // 4. gráfico da curva
    slide(
      `<div class="sec">03 · A curva do meta</div>
      <div class="h" style="font-size:50px;">Cartas por nível numa lista de torneio</div>
      <div class="sub">Média de cartas de cada nível nas 50 do deck principal.</div>
      ${curveBars()}
      <div class="note">Média: 22 cartas de nível 1–3, 21 de nível 4–5 e 7 de nível 6+. Na GD06 o meta ficou mais pesado: 8,5 cartas de nível 6+ (eram 5 na GD01).</div>`,
      p(4),
    ),
    // 5. cópias por faixa
    slide(
      `<div class="sec">04 · O rating</div>
      <div class="h" style="font-size:50px;">Quantas cópias as Unidades levam</div>
      <div class="sub">Cada linha é uma Unidade numa lista. Quanto mais alto o nível, menos vezes ela usa 4 cópias.</div>
      ${copiesStack()}
      <div class="note">Nível 6+: 4 cópias ainda é a escolha mais comum (39%), mas 61% das linhas ficam entre 1 e 3. Em média, uma lista tem 2 a 3 cartas diferentes de nível 6+, com 2,9 cópias cada.</div>`,
      p(5),
    ),
    // 6. arquétipos
    slide(
      `<div class="sec">05 · Cada deck, uma curva</div>
      <div class="h" style="font-size:50px;">Baratas × caras nos decks da GD06</div>
      <table class="spec"><tr><th>Arquétipo</th><th>Listas</th><th>Nível 1–3</th><th>Nível 6+</th></tr>${ARQUETIPOS.map(
        ([a, n, lo, hi]) => `<tr><td>${escapeHtml(a)}</td><td class="n" style="color:#94a3b8;">${n}</td><td class="n">${lo}</td><td class="n">${hi}</td></tr>`,
      ).join("")}</table>
      <div class="note">Média de cartas por lista. O Zaku do Char aposta em cartas baratas e velocidade; Sazabi divide o deck meio a meio. Não existe curva certa: existe a curva do seu plano de jogo.</div>`,
      p(6),
    ),
    // 7. probabilidade
    slide(
      `<div class="sec">06 · A matemática</div>
      <div class="h" style="font-size:50px;">Chance de ver a carta</div>
      <table class="spec"><tr><th>No deck</th><th>Mão de 5</th><th>Com mulligan</th><th>Em 15 cartas</th><th>Todas nos escudos</th></tr>${PROB.map(
        (r) => `<tr><td>${r[0]}</td><td class="n">${r[1]}</td><td class="n">${r[2]}</td><td class="n">${r[3]}</td><td class="n" style="color:#f87171;">${r[4]}</td></tr>`,
      ).join("")}</table>
      <div class="box" style="font-size:25px;"><div class="q">E o outro lado</div>Com 7 cartas de nível 6+ no deck, a mão inicial vem com 2 ou mais delas em 14% das vezes. Com 12, em 35%. Com 16, em mais da metade.</div>
      <div class="note">Deck de 50, ao menos 1 cópia. Mulligan: a mão volta inteira e você compra 5 novas. Escudos: as 6 cartas do topo depois da mão.</div>`,
      p(7),
    ),
    // 8. dicas do instrutor (folha de caderno)
    instructorNoteSlideHtml(INSTRUCTOR_SLIDE, TITLE, p(8)),
    // 9. simulador
    slideDocument({
      badge: "SIMULADOR",
      accent: ACCENT,
      css: CSS,
      pager: p(9),
      cta: "Grátis, com a sua conta do Anaheim Hub",
      body: `<div class="sec">Agora é com você</div>
      <div class="h" style="font-size:64px;">Teste a sua curva</div>
      <div class="sub">Teoria é bom. Embaralhar mil vezes é melhor.</div>
      <div class="steps">
        <div class="step"><div class="n">1</div><div><div class="t">Monte no Deckbuilder</div><div class="d">Veja a curva de nível e custo e a chance de abrir com uma jogada barata.</div></div></div>
        <div class="step"><div class="n">2</div><div><div class="t">Tire mãos iniciais</div><div class="d">Simule a mão de 5 e o mulligan quantas vezes quiser.</div></div></div>
        <div class="step"><div class="n">3</div><div><div class="t">Jogue contra o Zero System</div><div class="d">Partidas rápidas contra o bot mostram onde a curva trava.</div></div></div>
      </div>
      <div class="url">${SIMULADOR}</div>`,
    }),
  ];
}

/** arte 9:16 do Story do simulador (vira vídeo com zoom lento pelo renderArticleStory) */
function simulatorStoryHtml(): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
  html, body { width: ${REEL_WIDTH}px; height: ${REEL_HEIGHT}px; overflow: hidden; }
  body { background: #020617; color: #f8fafc; padding: 230px 80px 300px; display: flex; flex-direction: column;
    background-image: linear-gradient(rgba(74,222,128,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(74,222,128,0.07) 1px, transparent 1px); background-size: 54px 54px; }
  .badge { align-self: flex-start; border: 3px solid #4ade80; color: #4ade80; padding: 10px 22px; font-size: 30px; letter-spacing: 0.22em; font-weight: 800; font-family: monospace; }
  .t { font-size: 104px; font-weight: 900; line-height: 1; text-transform: uppercase; margin-top: 40px; }
  .t b { color: #4ade80; }
  .s { font-size: 40px; color: #94a3b8; margin-top: 30px; line-height: 1.35; }
  .q { margin-top: 70px; display: flex; flex-direction: column; gap: 26px; }
  .q div { font-size: 44px; font-weight: 800; border-left: 8px solid #4ade80; padding: 10px 0 10px 28px; }
  .q span { color: #facc15; }
  .u { margin-top: auto; background: #4ade80; color: #020617; text-align: center; font-family: monospace; font-size: 58px; font-weight: 900; padding: 34px; border-radius: 14px; }
  .b { margin-top: 26px; text-align: center; font-size: 30px; letter-spacing: 0.3em; color: #4ade80; font-family: monospace; }
</style></head><body>
  <div class="badge">ACADEMIA · SIMULADOR</div>
  <div class="t">4 cópias<br/>ou <b>2?</b></div>
  <div class="s">Não decida no achismo. Teste a curva do seu deck.</div>
  <div class="q"><div>Tire <span>mãos iniciais</span></div><div>Treine o <span>mulligan</span></div><div>Jogue contra o <span>Zero System</span></div></div>
  <div class="u">${SIMULADOR}</div>
  <div class="b">LINK NA BIO</div>
</body></html>`;
}

// ---------- artigo do site ----------

function articleMarkdown(img: { curve: string; copies: string; archetypes: string; prob: string; rule: string; level: string; simulator: string }): string {
  return `O deck principal de Gundam Card Game tem **exatamente 50 cartas** (mais o deck de recursos, à parte). Essa é a regra, e ela é simples. O que separa um deck que funciona de um que trava é outra coisa: **o rating**, quantas cópias de cada carta você coloca, e **a curva**, como o nível e o custo dessas cartas se distribuem.

Essas duas escolhas definem quais cartas você vai ver no começo da partida e como vai responder ao que o oponente fizer. Neste artigo, partimos do texto do nosso instrutor (em destaque no topo) e cruzamos com os números de **${N_LISTAS} listas de torneio** registradas no Anaheim Hub.

## A regra: até 4 cópias por código

Cada carta pode entrar no deck com **até 4 cópias** (salvo banlist e restrições). O detalhe que muita gente deixa passar: o limite é contado pelo **código da carta**, impresso no canto, e não pelo nome.

Hoje existem 5 versões do velho RX-78-2, todas chamadas "Gundam", com códigos diferentes: GD01-001, GD01-013, GD04-001, GD04-008 e ST01-001. Dá para ter 4 cópias de cada uma, desde que nenhum código passe de 4. O mesmo vale para Pilotos, Comandos e Bases.

![A regra das 4 cópias por código](${img.rule})

## Nível e custo: a curva do Gundam

Toda carta tem dois números que importam aqui:

- **Nível**: quantos recursos você precisa ter em jogo para poder jogar a carta. Diz *quando* ela entra.
- **Custo**: quantos recursos você gasta (descansa) para jogá-la. Diz *quanto* ela pesa no turno.

Quem vem do Magic conhece a ideia como curva de mana. No Gundam a curva tem esse segundo eixo, e ele cria decisões interessantes. Um exemplo do instrutor: **Silver Bullet** (GD04-068) é nível 5, mas custa só 3. No turno em que você chega a 5 recursos, com duas **Gundam Lfrith** (GD01-086, custo 2) e um **Guntank** (GD01-008, custo 1) na mão, vale baixar o Silver Bullet?

As duas linhas gastam os 5 recursos: Silver Bullet + 1 Lfrith, ou 2 Lfrith + Guntank (três corpos na mesa). A resposta honesta é: **depende da situação de jogo**. Contra um deck agressivo, três bloqueadores podem valer mais. Se você precisa de uma Unidade que aguente dano de efeito, o Silver Bullet faz isso melhor.

![Nível diz quando, custo diz quanto](${img.level})

Alguns decks têm linhas de jogo bem definidas. Os mais agressivos, como os de Zeon com o Zaku do Char, baixam o máximo de unidades baratas nos primeiros turnos para controlar a mesa e só depois trazem as peças pesadas. Mas nem sempre as cartas certas aparecem. **É aí que o rating entra.**

## O que as listas de torneio mostram

Pegamos todas as listas completas e legais (50 cartas no deck principal) do nosso banco de torneios. Em média, uma lista tem:

| Faixa | Cartas por lista | GD06 |
|---|---|---|
| Nível 1 a 3 | 21,9 | 20,0 |
| Nível 4 e 5 | 21,5 | 21,5 |
| Nível 6 ou mais | 6,6 | 8,5 |

![Cartas por nível numa lista de torneio](${img.curve})

Duas coisas chamam atenção. Primeiro, o miolo da curva está nos níveis 3 e 4. Segundo, o meta está ficando mais pesado a cada coleção: as cartas de nível 6+ por lista foram de 5,0 na GD01 para 8,5 na GD06.

### Quantas cópias cada faixa leva

Aqui está o coração do texto do instrutor. Olhando só as Unidades:

| Unidades | 1 cópia | 2 cópias | 3 cópias | 4 cópias |
|---|---|---|---|---|
| Nível 1 a 3 | 2% | 12% | 14% | **71%** |
| Nível 4 e 5 | 6% | 23% | 24% | **47%** |
| Nível 6 ou mais | 11% | 25% | 25% | **39%** |

![Quantas cópias as Unidades levam](${img.copies})

As baratas quase sempre usam 4 cópias. Nas de nível 6+, 4 cópias ainda é a escolha mais comum, mas **61% das linhas ficam entre 1 e 3 cópias**. Em média, uma lista tem de 2 a 3 cartas diferentes de nível 6+, com 2,9 cópias cada: exatamente o "duas ou três cartas caras, com duas ou três cópias" que o instrutor descreve.

### Cada arquétipo, uma curva

| Arquétipo (GD06) | Listas | Nível 1–3 | Nível 6+ |
|---|---|---|---|
${ARQUETIPOS.map(([a, n, lo, hi]) => `| ${a} | ${n} | ${lo} | ${hi} |`).join("\n")}

![Baratas e caras nos decks da GD06](${img.archetypes})

O Zaku do Char joga com mais de 34 cartas baratas e quase nenhuma cara. O Sazabi divide o deck meio a meio. Não existe curva certa: existe a curva que serve ao plano de jogo do seu deck.

## A matemática da mão inicial

Por que 4 cópias nas baratas e menos nas caras? Porque cada cópia muda a chance de você ver a carta. Num deck de 50, com mão inicial de 5:

| Cópias no deck | Na mão inicial | Com um mulligan | Nas 15 primeiras cartas | Todas nos escudos |
|---|---|---|---|---|
${PROB.map((r) => `| ${r.join(" | ")} |`).join("\n")}

![Chance de ver a carta](${img.prob})

Leia assim:

- **A carta que você precisa ver cedo merece as 4 cópias.** Ela aparece na mão inicial em 35% das partidas e, se você fizer o mulligan para procurá-la, em 58%. É por isso que decks rápidos usam três ou quatro unidades com papel parecido, todas no máximo: qualquer uma delas resolve.
- **Os escudos também prendem cartas.** As 6 cartas do topo depois da mão viram escudos, e cada cópia tem 12% de chance de parar lá. Com 1 cópia, perder a carta para os escudos é comum; com 2 cópias, perder as duas acontece em pouco mais de 1% das partidas. Por isso vale ter um plano B: outra carta que cumpra o papel da peça-chave.
- **A carta cara em excesso trava o começo.** Com 7 cartas de nível 6+ no deck, a mão inicial vem com 2 ou mais delas em 14% das vezes. Com 12, em 35%. Com 16, em mais da metade. Cortar a carta cara para 2 ou 3 cópias reduz esse risco sem tirar a chance de vê-la ao longo da partida.

## Então, quantas cópias?

Um guia rápido, para usar com bom senso:

1. **4 cópias**: a jogada barata que faz o deck andar, a peça que define o arquétipo, a carta que você quer ver em quase toda partida.
2. **3 cópias**: cartas importantes que não precisam estar na mão de abertura, ou que ficam fracas repetidas.
3. **2 cópias**: finalizadores caros e respostas para situações específicas. Aparecem quando importa e não entopem a mão.
4. **1 cópia**: tecnologia para um matchup, ou a carta que você busca com efeito.

Claro, sempre existem exceções. Considere o arquétipo, a sinergia e as vantagens que cada carta traz para a estratégia. Um deck que busca cartas no deck ou compra muito pode se permitir usar menos cópias.

## Teste no simulador

Teoria ajuda, mas o melhor jeito de entender a sua curva é embaralhar, tirar mãos iniciais e jogar. O Anaheim Hub tem tudo isso de graça:

1. **Monte o deck no [Deckbuilder](/deckbuilder)**: a análise mostra a curva de nível e custo e a chance de abrir com uma jogada barata.
2. **Tire mãos iniciais**: na página do deck, simule a mão de 5 e o mulligan quantas vezes quiser.
3. **Jogue contra o Zero System no [simulador](/simulador)**: partidas rápidas contra o bot mostram onde a curva trava. Quer praticar com calma? Use o [modo treino](/simulador/treino).

![Teste a sua curva no simulador](${img.simulator})

**Monte seu deck, teste a curva e conta pra gente no Instagram [@anaheimhub](https://www.instagram.com/anaheimhub/) quantas cópias do seu finalizador você usa.**

## Como fizemos as contas

- **Listas**: ${N_LISTAS} listas de torneio completas e legais (50 cartas no deck principal, nenhum código acima de 4 cópias) do Veda System do Anaheim Hub, de GD01 a GD06, extraídas em 14/12/2026. O deck de recursos não entra na conta. Fontes dos torneios: DigiLab, Egman Events e torneios registrados no site; veja em [Torneios](/torneios).
- **Faixas de nível**: o nível impresso na carta. "Linhas de Unidade" contam cada Unidade diferente (por código) dentro de cada lista.
- **Probabilidades**: distribuição hipergeométrica, deck de 50 e mão inicial de 5. No mulligan, a mão volta inteira para o deck, que é embaralhado, e você compra 5 novas. Os escudos são as 6 cartas do topo depois da mão.`;
}

// ---------- execução ----------

const uploadRoot = path.resolve(process.cwd(), process.env.LOCAL_UPLOAD_DIR || "public/uploads");
const socialDir = path.join(uploadRoot, "social");
const stamp = Date.now();
const file = (name: string) => ({ abs: path.join(socialDir, `social-rating-curva-${stamp}-${name}`), url: `/uploads/social/social-rating-curva-${stamp}-${name}` });

async function main() {
  const post = await prisma.socialMediaPost.findFirst({
    where: { type: SocialPostType.ACADEMY, title: { in: [OLD_TITLE, TITLE] }, status: { in: [SocialPostStatus.PENDING_APPROVAL, SocialPostStatus.DRAFT, SocialPostStatus.APPROVED, SocialPostStatus.FAILED] } },
    orderBy: { createdAt: "desc" },
  });
  if (!post) throw new Error("post pendente da Academia não encontrado (já publicado?)");
  console.log(`post: ${post.id} [${post.status}] agendado ${post.scheduledFor?.toISOString() ?? "-"}`);

  const codes = ["GD04-068", "GD01-086", "GD01-008", "ST01-001"];
  const rows = await prisma.card.findMany({ where: { code: { in: codes }, imageUrl: { startsWith: "https://" } }, select: { code: true, nameEn: true, imageUrl: true, rarity: true } });
  const cards: Record<string, CardImg> = {};
  // arte comum primeiro (raridade sem "+" nem promo); a alternativa só se for a única
  const plain = (r: string | null) => !r || !/[+]|P$/i.test(r);
  for (const r of [...rows].sort((a, b) => Number(plain(b.rarity)) - Number(plain(a.rarity)))) {
    if (!cards[r.code]) cards[r.code] = { code: r.code, name: r.nameEn, imageUrl: r.imageUrl };
  }
  console.log(`imagens de carta: ${Object.keys(cards).length}/${codes.length}`);

  // carrossel
  const slides = buildSlides(cards);
  const slideFiles = slides.map((_, i) => file(`${i + 1}.jpg`));
  const done = await renderSlides(slides, slideFiles.map((f) => f.abs));
  if (done.some((ok) => !ok)) throw new Error(`slides que não renderizaram: ${done.map((ok, i) => (ok ? "" : i + 1)).filter(Boolean).join(", ")}`);
  const mediaUrls = slideFiles.map((f) => f.url);
  console.log(`carrossel: ${mediaUrls.length} slides`);

  // capa larga do artigo
  const coverDir = path.join(uploadRoot, "capas-site");
  fs.mkdirSync(coverDir, { recursive: true });
  const coverName = `rating-curva-${stamp}.jpg`;
  const coverHtml = articleWideCoverHtml({
    series: "Academia",
    title: "Rating e curva",
    subtitle: `Quantas cópias de cada carta · ${N_LISTAS} listas de torneio`,
    accent: ACCENT,
    cards: ["GD04-068", "GD01-086", "GD01-008", "ST01-001"].map((c) => cards[c]).filter((c): c is CardImg => !!c?.imageUrl).map((c) => ({ name: c.name, imageUrl: c.imageUrl! })),
    fallbackImage: null,
  });
  const [coverOk] = await renderSlides([coverHtml], [path.join(coverDir, coverName)], { width: WIDE_COVER_WIDTH, height: WIDE_COVER_HEIGHT });
  const coverImage = coverOk ? `/uploads/capas-site/${coverName}` : mediaUrls[0];
  console.log(`capa larga: ${coverOk ? "sim" : "não (usa o slide 1)"}`);

  // artigo
  const author = await prisma.user.findFirst({ where: { role: UserRole.ADMIN }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!author) throw new Error("sem usuário admin para assinar o artigo");
  const contentMd = articleMarkdown({
    rule: mediaUrls[1],
    level: mediaUrls[2],
    curve: mediaUrls[3],
    copies: mediaUrls[4],
    archetypes: mediaUrls[5],
    prob: mediaUrls[6],
    simulator: mediaUrls[8],
  });
  const excerpt = `Até 4 cópias por código, 50 cartas no deck: o que ${N_LISTAS} listas de torneio mostram sobre quantas cópias usar e como montar a curva de nível e custo. Com as dicas do instrutor e um convite para testar no simulador.`;
  const articleData = {
    title: ARTICLE_TITLE,
    excerpt,
    contentMd,
    coverImage,
    instructorNote: INSTRUCTOR_TEXT,
    aiDraft: false,
    tags: ["instagram", "academia", "deckbuilding"],
    postType: PostType.GUIDE,
    status: PostStatus.PUBLISHED,
  };
  const existingArticle = await prisma.post.findUnique({ where: { slug: SLUG }, select: { id: true, publishedAt: true } });
  const article = existingArticle
    ? await prisma.post.update({ where: { id: existingArticle.id }, data: articleData, select: { id: true, slug: true } })
    : await prisma.post.create({ data: { ...articleData, slug: SLUG, authorId: author.id, publishedAt: new Date() }, select: { id: true, slug: true } });
  // o artigo antigo do post (se a aprovação antiga tivesse criado um) não existe: o post nunca foi aprovado
  const base = socialPublicAppUrl();
  const link = instagramShortLink(base, article.slug);
  console.log(`artigo: /articles/${article.slug} ${existingArticle ? "atualizado" : "criado"}`);

  // stories: novo artigo no site + chamada para o simulador
  const storyArticle = { title: ARTICLE_TITLE, kind: "GUIA", coverUrl: `${base}${coverImage}`, articleUrl: link };
  const story1 = file("story1.mp4");
  const s1 = await renderArticleStory(storyArticle, story1.abs);
  const simArt = file("story-simulador.jpg");
  const [simOk] = await renderSlides([simulatorStoryHtml()], [simArt.abs], { width: REEL_WIDTH, height: REEL_HEIGHT });
  const simDataUri = simOk ? `data:image/jpeg;base64,${fs.readFileSync(simArt.abs).toString("base64")}` : "";
  const story2 = file("story2.mp4");
  const s2 = simDataUri ? await renderArticleStory({ title: "Teste a sua curva no simulador", kind: "SIMULADOR", articleUrl: SIMULADOR, storyImageUrl: simDataUri }, story2.abs) : { videoOk: false };
  console.log(`stories: artigo ${s1.videoOk ? "sim" : "não"} · simulador ${s2.videoOk ? "sim" : "não"}`);
  const storyVideos = [s1.videoOk ? story1.url : null, s2.videoOk ? story2.url : null].filter((u): u is string => !!u);

  // post do carrossel: texto novo, aprovado no horário da agenda
  const text = caption(link);
  const problems = captionProblems(text);
  if (problems.length) throw new Error(problems.join(" "));
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(post.metadata || "{}");
  } catch {
    /* metadata antiga ilegível: recomeça */
  }
  const altTexts = [
    "Capa da Academia Anaheim Hub: Rating e curva, quantas cópias de cada carta colocar no deck de Gundam Card Game",
    "A regra: deck de 50 cartas e até 4 cópias por código; tabela com as 5 versões do Gundam RX-78-2",
    "Nível e custo: Silver Bullet nível 5 custo 3, Gundam Lfrith custo 2 e Guntank custo 1",
    "Gráfico de barras: média de cartas por nível nas listas de torneio, todas as coleções e GD06",
    "Gráfico: porcentagem de Unidades com 1, 2, 3 ou 4 cópias por faixa de nível",
    "Tabela: cartas de nível 1 a 3 e de nível 6 ou mais nos arquétipos da GD06",
    "Tabela: chance de ver uma carta na mão inicial conforme o número de cópias",
    "Dicas do instrutor sobre rating e curva, em folha de caderno",
    "Chamada para testar a curva no simulador do Anaheim Hub",
  ];
  const sources = [
    { label: "Torneios e listas (Veda System)", url: "/torneios" },
    { label: "Simulador do Anaheim Hub", url: "/simulador" },
    { label: "Silver Bullet (GD04-068)", url: "/cards/GD04-068" },
    { label: "Gundam Lfrith (GD01-086)", url: "/cards/GD01-086" },
    { label: "Guntank (GD01-008)", url: "/cards/GD01-008" },
  ];
  const facts = [
    `${N_LISTAS} listas completas de torneio (GD01 a GD06)`,
    "Unidades de nível 1–3 com 4 cópias: 71% das linhas; nível 4–5: 47%; nível 6+: 39%",
    "Por lista: 21,9 cartas de nível 1–3, 21,5 de nível 4–5, 6,6 de nível 6+ (GD06: 20,0 / 21,5 / 8,5)",
    "Mão inicial (5 de 50) com ao menos 1 cópia: 4 cópias 35%, 3 cópias 28%, 2 cópias 19%, 1 cópia 10%",
  ];
  const nextMeta = {
    ...meta,
    hashtags: HASHTAGS,
    hook: "🎓 ACADEMIA: 4 cópias de tudo? Nem sempre.",
    cta: `Teste a sua curva no simulador: ${SIMULADOR}`,
    facts,
    sources,
    altTexts,
    coverSubtitle: `Quantas cópias de cada carta · ${N_LISTAS} listas de torneio`,
    instructorSlideUrl: mediaUrls[7],
    articleSlug: article.slug,
    storyArticle,
    storyVideoUrl: storyVideos[0] ?? null,
    storyEnabled: storyVideos.length > 0,
    storyTitle: "NOVO GUIA NO SITE",
    extraStoryVideoUrls: storyVideos.slice(1),
    avulso: "rating-curva",
  };
  await prisma.socialMediaPost.update({
    where: { id: post.id },
    data: {
      title: TITLE,
      caption: text,
      imageUrl: mediaUrls[0],
      mediaUrls,
      instructorDraft: INSTRUCTOR_DRAFT,
      instructorText: INSTRUCTOR_TEXT,
      articleId: article.id,
      metadata: JSON.stringify(nextMeta),
      status: SocialPostStatus.APPROVED,
      approvedAt: new Date(),
      publishError: null,
      rejectedReason: null,
    },
  });
  console.log(`carrossel aprovado para ${post.scheduledFor?.toISOString() ?? "agora"} · legenda ${text.length} caracteres · ${storyVideos.length} stories`);

  // Reel de dados: post à parte, no fim do dia
  const reelInput: DataReelInput = {
    badge: "ACADEMIA · RATING",
    title: "Vai abrir com ela?",
    subtitle: "Chance de ter a carta na mão inicial (5 de 50)",
    bars: [
      { label: "4 cópias", value: 0.353, display: "35%", delta: { text: "58% c/ mulligan", tone: "up" } },
      { label: "3 cópias", value: 0.276, display: "28%", delta: { text: "48% c/ mulligan", tone: "up" } },
      { label: "2 cópias", value: 0.192, display: "19%", delta: { text: "35% c/ mulligan", tone: "up" } },
      { label: "1 cópia", value: 0.1, display: "10%", delta: { text: "19% c/ mulligan", tone: "up" } },
    ],
    footnote: `Nas ${N_LISTAS} listas de torneio, 71% das Unidades baratas usam 4 cópias. Nas de nível 6+, só 39%.`,
    cta: "Teste a sua curva no simulador",
    url: SIMULADOR,
  };
  const reelVideo = file("reel.mp4");
  const reelCover = file("reel-capa.jpg");
  const reel = await renderDataReel(reelInput, reelVideo.abs, reelCover.abs);
  if (!reel.videoOk || !reel.coverOk) {
    console.log("Reel: não renderizou (sem ffmpeg ou navegador) — fica só o carrossel");
  } else {
    const reelText = reelCaption(link);
    const reelProblems = captionProblems(reelText);
    if (reelProblems.length) throw new Error(reelProblems.join(" "));
    const reelData = {
      type: SocialPostType.ACADEMY,
      status: SocialPostStatus.APPROVED,
      title: "Academia: chance de abrir com a carta (Reel)",
      caption: reelText,
      imageUrl: reelCover.url,
      mediaUrls: [reelVideo.url],
      scheduledFor: REEL_AT,
      approvedAt: new Date(),
      instructorText: INSTRUCTOR_TEXT,
      instructorDraft: INSTRUCTOR_DRAFT,
      articleId: article.id,
      slotKey: "avulso-rating-curva-reel",
      metadata: JSON.stringify({
        mediaKind: "REEL",
        videoUrl: reelVideo.url,
        dataReel: true,
        hashtags: HASHTAGS,
        facts,
        sources,
        articleSlug: article.slug,
        avulso: "rating-curva",
      }),
    };
    const existingReel = await prisma.socialMediaPost.findUnique({ where: { slotKey: reelData.slotKey }, select: { id: true, status: true } });
    if (existingReel && existingReel.status === SocialPostStatus.PUBLISHED) console.log("Reel: já publicado, não mexi");
    else if (existingReel) await prisma.socialMediaPost.update({ where: { id: existingReel.id }, data: reelData });
    else await prisma.socialMediaPost.create({ data: reelData });
    console.log(`Reel: aprovado para ${REEL_AT.toISOString()}`);
  }
  console.log(`prévia: ${base}/articles/${article.slug}`);
}

/** prévia local (sem banco): RATING_CURVA_PREVIEW=<pasta> desenha os slides e as artes 9:16 */
async function preview(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const slides = buildSlides({});
  await renderSlides(slides, slides.map((_, i) => path.join(dir, `slide-${i + 1}.jpg`)));
  await renderSlides([simulatorStoryHtml()], [path.join(dir, "story-simulador.jpg")], { width: REEL_WIDTH, height: REEL_HEIGHT });
  console.log(caption("anaheimhub.com/ig/" + SLUG).length, "caracteres na legenda");
}

(process.env.RATING_CURVA_PREVIEW ? preview(process.env.RATING_CURVA_PREVIEW) : main())
  .catch((err) => {
    console.error("falhou:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
