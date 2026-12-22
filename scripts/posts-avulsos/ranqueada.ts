/* Post avulso do Simulador: "Ranqueada aberta (beta)" — anúncio da fila ranqueada, convite para testar e pedido de
 * feedback. Mesmo modelo do rating-curva.ts (tarefa post-avulso-ranqueada da Manutenção da VPS):
 *  - carrossel de 9 slides (como entrar, quanto vale uma partida, regras da contagem, temporadas, ranking, beta e o que
 *    testar, como mandar feedback, chamada final);
 *  - 2 stories (artigo novo no site + chamada para o ranking) que saem junto com o carrossel;
 *  - Reel de dados ("quanto vale uma vitória"), como post à parte no dia seguinte;
 *  - artigo completo no site (publicado na hora).
 * Os números de pontos vêm do próprio motor da ranqueada (server/rankedRating.ts), então batem com o que o jogador vê.
 * Posts entram APROVADOS nos horários de CARROSSEL_AT e REEL_AT: rodar a tarefa é a aprovação.
 * Pode rodar de novo: acha os posts pelo slotKey e o artigo pelo slug, e só atualiza (post já publicado não é mexido).
 * Prévia local sem banco: RANQUEADA_PREVIEW=<pasta> desenha os slides, a capa e a arte do Story. */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PostStatus, PostType, SocialPostStatus, SocialPostType, UserRole, PrismaClient } from "@prisma/client";
import {
  articleWideCoverHtml,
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
import { eloDelta, seasonStartRating, PROVISIONAL_GAMES, RATING_START } from "../../server/rankedRating.ts";

const TITLE = "Ranqueada aberta (beta): jogue, suba no ranking e ajude a testar";
const ARTICLE_TITLE = "Ranqueada no simulador (beta): como funciona o rating, o ranking e como ajudar nos testes";
const SLUG = "ranqueada-no-simulador-beta";
const HASHTAGS = ["GundamCardGame", "GundamBrasil", "TCGBrasil", "SimuladorGundam", "AnaheimHub"];
/** carrossel + stories: terça 22/12, 18h de Brasília (fora do horário do post da agenda, 12h) */
const CARROSSEL_AT = new Date("2026-12-22T21:00:00Z");
/** Reel de dados: quarta 23/12, 19h de Brasília */
const REEL_AT = new Date("2026-12-23T22:00:00Z");
const SLOT_CARROSSEL = "avulso-ranqueada-carrossel";
const SLOT_REEL = "avulso-ranqueada-reel";
const SIMULADOR = "anaheimhub.com/simulador";
const RANKING = "anaheimhub.com/ranking";
const DISCORD = "https://discord.gg/Q83CCuphjU";
/** temporada atual em produção quando o post foi escrito (formato: todas as coleções legais) */
const TEMPORADA = "GD06";

// ---------- números (do motor da ranqueada) ----------

const OPONENTES = [1200, 1000, 800];
const sign = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
/** pontos de quem tem 1000 contra cada oponente: [vitória, derrota] nas partidas provisórias e depois */
const PONTOS = OPONENTES.map((op) => ({
  op,
  provWin: eloDelta(RATING_START, op, 1, 0),
  provLoss: eloDelta(RATING_START, op, 0, 0),
  win: eloDelta(RATING_START, op, 1, PROVISIONAL_GAMES),
  loss: eloDelta(RATING_START, op, 0, PROVISIONAL_GAMES),
}));
const RESET = [1300, 1150, 900].map((r) => ({ antes: r, depois: seasonStartRating(r) }));

// ---------- textos ----------

function caption(link: string): string {
  const [alto, , baixo] = PONTOS;
  const body = `🏆 A RANQUEADA ABRIU! (beta)

O simulador do Anaheim Hub agora tem fila ranqueada. Entre com a sua conta, escolha o deck e clique em "Ranqueada (Fila Online)".

Como funciona:
• Todo mundo começa com ${RATING_START} de rating
• Vencer quem tem rating maior vale mais: contra ${alto.op}, uma vitória dá ${sign(alto.provWin)}; contra ${baixo.op}, ${sign(baixo.provWin)}
• Nas ${PROVISIONAL_GAMES} primeiras partidas o rating muda mais rápido
• Casual e ranqueada têm filas separadas
• Ranking público: ${RANKING}

É BETA: os números e as regras podem ser ajustados com o feedback de vocês. Aproveita e testa também as cartas do GD07 em prévia.

🐞 Achou um bug? Use o botão de inseto na mesa (ele manda a situação da partida) ou fale com a gente no Discord.

Quem vai ser o primeiro do ranking? 👇

📖 Tudo sobre a ranqueada: ${link} (link na bio)`;
  return withHashtags(body, HASHTAGS);
}

function reelCaption(link: string): string {
  const [alto, igual, baixo] = PONTOS;
  const body = `🏆 Quanto vale uma vitória na ranqueada?

Com ${RATING_START} de rating, nas ${PROVISIONAL_GAMES} primeiras partidas:
• Contra ${alto.op}: ${sign(alto.provWin)} (perder custa só ${Math.abs(alto.provLoss)})
• Contra ${igual.op}: ${sign(igual.provWin)}
• Contra ${baixo.op}: ${sign(baixo.provWin)} (perder custa ${Math.abs(baixo.provLoss)})

Depois disso o rating anda mais devagar: ${sign(alto.win)}, ${sign(igual.win)} e ${sign(baixo.win)}.

A ranqueada está em beta no simulador do Anaheim Hub. Bora subir? ${RANKING}

📖 Como funciona: ${link} (link na bio)`;
  return withHashtags(body, HASHTAGS);
}

// ---------- slides (1080x1350) ----------

const ACCENT = "#fbbf24";
const CSS = `
  .main { justify-content: center; }
  .sec { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 22px; color: #fbbf24; letter-spacing: 0.2em; text-transform: uppercase; }
  .h { font-size: 58px; font-weight: 900; line-height: 1.05; text-transform: uppercase; margin-top: 10px; }
  .sub { font-size: 28px; color: #94a3b8; margin-top: 14px; line-height: 1.4; }
  .txt { font-size: 29px; line-height: 1.45; color: #e2e8f0; margin-top: 22px; }
  .txt b, .sub b { color: #fbbf24; }
  .beta { display: inline-block; align-self: flex-start; width: fit-content; border: 3px solid #fbbf24; color: #fbbf24; font-family: monospace; font-weight: 900; font-size: 30px; letter-spacing: 0.3em; padding: 6px 18px; margin-top: 18px; }
  .plate { margin-top: 50px; border: 2px solid rgba(251,191,36,0.5); background: rgba(251,191,36,0.06); border-radius: 16px; padding: 34px 40px; display: flex; align-items: center; justify-content: space-between; }
  .plate .l { font-size: 24px; letter-spacing: 0.2em; text-transform: uppercase; color: #94a3b8; font-family: monospace; }
  .plate .v { font-size: 150px; font-weight: 900; line-height: 1; color: #fbbf24; }
  .box { margin-top: 26px; border-left: 6px solid #fbbf24; padding: 18px 26px; background: rgba(251,191,36,0.07); font-size: 27px; line-height: 1.45; }
  .box .q { font-size: 17px; letter-spacing: 0.18em; text-transform: uppercase; color: #fbbf24; margin-bottom: 8px; }
  table.spec { width: 100%; border-collapse: collapse; margin-top: 26px; font-size: 27px; }
  table.spec td, table.spec th { border: 1px solid rgba(148,163,184,0.25); padding: 14px 18px; text-align: left; }
  table.spec th { font-size: 16px; letter-spacing: 0.14em; text-transform: uppercase; color: #94a3b8; background: rgba(251,191,36,0.06); }
  table.spec td.n { text-align: right; font-weight: 900; white-space: nowrap; }
  td.up { color: #4ade80; } td.down { color: #f87171; }
  .note { margin-top: 18px; font-size: 20px; color: #64748b; line-height: 1.4; }
  .steps { display: flex; flex-direction: column; gap: 18px; margin-top: 30px; }
  .step { display: flex; gap: 22px; align-items: flex-start; background: rgba(15,23,42,0.85); border: 1px solid rgba(251,191,36,0.35); border-radius: 10px; padding: 22px 26px; }
  .step .n { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 40px; font-weight: 900; color: #fbbf24; line-height: 1; min-width: 40px; }
  .step .t { font-size: 30px; font-weight: 800; }
  .step .d { font-size: 22px; color: #94a3b8; margin-top: 6px; line-height: 1.35; }
  .rank { margin-top: 26px; display: flex; flex-direction: column; gap: 12px; }
  .rank .r { display: flex; align-items: center; gap: 22px; background: rgba(15,23,42,0.85); border: 1px solid rgba(148,163,184,0.2); border-radius: 10px; padding: 18px 24px; font-size: 28px; }
  .rank .r .p { font-family: monospace; font-weight: 900; color: #64748b; width: 50px; }
  .rank .r .nm { flex: 1; font-weight: 800; }
  .rank .r .tag { font-size: 15px; letter-spacing: 0.14em; text-transform: uppercase; color: #94a3b8; border: 1px solid #334155; padding: 4px 10px; }
  .rank .r .v { font-weight: 900; color: #fbbf24; font-size: 34px; }
  .reset { display: flex; flex-direction: column; gap: 16px; margin-top: 28px; }
  .reset .x { display: flex; align-items: center; justify-content: center; gap: 30px; font-size: 54px; font-weight: 900; background: rgba(15,23,42,0.85); border: 1px solid rgba(251,191,36,0.3); border-radius: 12px; padding: 18px; }
  .reset .x .a { color: #94a3b8; } .reset .x .b { color: #fbbf24; } .reset .x .ar { color: #64748b; font-size: 40px; }
  .url { margin-top: 26px; text-align: center; font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 44px; font-weight: 900; color: #020617; background: #fbbf24; padding: 20px; border-radius: 10px; }
  .url.alt { background: transparent; color: #fbbf24; border: 3px solid #fbbf24; }`;

const CTA = `Ranking ao vivo: ${RANKING}`;
const slide = (body: string, pager: string, cta = CTA) => slideDocument({ badge: "SIMULADOR · BETA", accent: ACCENT, css: CSS, body, pager, cta });

function pointsTable(): string {
  const rows = PONTOS.map(
    (p) =>
      `<tr><td>Rating ${p.op}${p.op === RATING_START ? " (igual)" : ""}</td><td class="n up">${sign(p.provWin)}</td><td class="n down">${sign(p.provLoss)}</td><td class="n up" style="opacity:.75">${sign(p.win)}</td><td class="n down" style="opacity:.75">${sign(p.loss)}</td></tr>`,
  ).join("");
  return `<table class="spec"><tr><th>Oponente</th><th>Vitória</th><th>Derrota</th><th>Vitória depois</th><th>Derrota depois</th></tr>${rows}</table>`;
}

function buildSlides(): string[] {
  const total = 9;
  const p = (i: number) => `${i}/${total}`;
  return [
    // 1. capa
    slide(
      `<div class="sec">Simulador · Nova fila</div>
      <div class="h" style="font-size:92px;">Ranqueada aberta</div>
      <div class="beta">BETA</div>
      <div class="sub" style="font-size:36px;color:#e2e8f0;">Jogue no simulador, suba no ranking e ajude a testar.</div>
      <div class="plate"><div><div class="l">Seu rating inicial</div><div class="note" style="margin-top:10px;font-size:22px;">Igual para todo mundo</div></div><div class="v">${RATING_START}</div></div>
      <div class="note" style="font-size:24px;color:#94a3b8;">Arraste ➜</div>`,
      p(1),
      "Como entrar, como pontua e como ajudar no beta",
    ),
    // 2. como entrar
    slide(
      `<div class="sec">01 · Como entrar</div>
      <div class="h">Três cliques</div>
      <div class="steps">
        <div class="step"><div class="n">1</div><div><div class="t">Entre com a sua conta</div><div class="d">A ranqueada é só para quem tem conta: é ela que guarda o seu rating.</div></div></div>
        <div class="step"><div class="n">2</div><div><div class="t">Abra o simulador e escolha o deck</div><div class="d">Deck salvo ou deck pronto. Ele precisa estar no formato da temporada (${TEMPORADA}: hoje todas as coleções valem).</div></div></div>
        <div class="step"><div class="n">3</div><div><div class="t">"Ranqueada (Fila Online)"</div><div class="d">Casual e ranqueada têm filas separadas: aqui você só encontra quem também está na ranqueada.</div></div></div>
      </div>`,
      p(2),
    ),
    // 3. pontos
    slide(
      `<div class="sec">02 · O rating</div>
      <div class="h" style="font-size:50px;">Quanto vale uma partida</div>
      <div class="sub">Para quem está com <b>${RATING_START}</b>. Vencer alguém mais forte vale mais; perder para alguém mais fraco custa mais.</div>
      ${pointsTable()}
      <div class="note">"Vitória" e "Derrota": nas ${PROVISIONAL_GAMES} primeiras partidas da temporada. "Depois": a partir da ${PROVISIONAL_GAMES + 1}ª, quando o rating anda mais devagar. Sistema Elo, o mesmo do xadrez.</div>`,
      p(3),
    ),
    // 4. regras da contagem
    slide(
      `<div class="sec">03 · O que conta</div>
      <div class="h" style="font-size:52px;">As regras da contagem</div>
      <div class="steps">
        <div class="step"><div class="n">⚡</div><div><div class="t">${PROVISIONAL_GAMES} partidas provisórias</div><div class="d">No começo o rating muda mais rápido, para achar o seu nível logo.</div></div></div>
        <div class="step"><div class="n">½</div><div><div class="t">Empate vale meio ponto</div><div class="d">Contra alguém igual, empate não muda nada.</div></div></div>
        <div class="step"><div class="n">🏳</div><div><div class="t">Abandonar conta como derrota</div><div class="d">Saiu da partida ou o tempo acabou: o outro lado vence.</div></div></div>
        <div class="step"><div class="n">🛠</div><div><div class="t">Erro do simulador não conta</div><div class="d">Partida que termina sem vencedor por falha nossa não mexe no rating de ninguém.</div></div></div>
      </div>`,
      p(4),
    ),
    // 5. temporadas
    slide(
      `<div class="sec">04 · Temporadas</div>
      <div class="h" style="font-size:52px;">Ranking por temporada</div>
      <div class="txt">O ranking atual é o da temporada <b>${TEMPORADA}</b>. Quando a próxima começar, todo mundo é <b>puxado para perto de ${RATING_START}</b> (metade do caminho) e o ranking anterior fica arquivado, para consulta.</div>
      <div class="reset">${RESET.map((r) => `<div class="x"><span class="a">${r.antes}</span><span class="ar">→</span><span class="b">${r.depois}</span></div>`).join("")}</div>
      <div class="note">Quem foi bem continua na frente, mas a temporada nova começa disputada.</div>`,
      p(5),
    ),
    // 6. ranking
    slide(
      `<div class="sec">05 · Ranking</div>
      <div class="h" style="font-size:52px;">Top 100 ao vivo</div>
      <div class="sub">Rating, pico da temporada e vitórias/derrotas de cada piloto, em ${RANKING}.</div>
      <div class="rank">
        <div class="r"><span class="p">#1</span><span class="nm">Seu nome aqui</span><span class="v">?</span></div>
        <div class="r"><span class="p">#2</span><span class="nm">…</span><span class="v">?</span></div>
        <div class="r"><span class="p">#3</span><span class="nm">…</span><span class="v">?</span></div>
        <div class="r"><span class="p">#…</span><span class="nm">Piloto novo</span><span class="tag">provisório</span><span class="v">${RATING_START}</span></div>
      </div>
      <div class="note">A tag "provisório" sai depois das ${PROVISIONAL_GAMES} primeiras partidas. O ranking está vazio: o primeiro lugar está em aberto.</div>`,
      p(6),
    ),
    // 7. beta e o que testar
    slide(
      `<div class="sec">06 · Beta</div>
      <div class="h" style="font-size:52px;">Ajude a testar</div>
      <div class="txt">A ranqueada está em <b>beta</b>: números e regras podem ser ajustados com o que vocês contarem. Enquanto joga, teste também:</div>
      <div class="steps">
        <div class="step"><div class="n">1</div><div><div class="t">As cartas do GD07 em prévia</div><div class="d">As reveladas até agora já estão no motor. As marcadas "Apta*" têm uma parte em revisão, explicada na página da carta.</div></div></div>
        <div class="step"><div class="n">2</div><div><div class="t">A fila casual e o Zero System</div><div class="d">Treine contra o bot antes de valer rating.</div></div></div>
      </div>`,
      p(7),
    ),
    // 8. feedback
    slide(
      `<div class="sec">07 · Feedback</div>
      <div class="h" style="font-size:52px;">Achou um bug?</div>
      <div class="steps">
        <div class="step"><div class="n">🐞</div><div><div class="t">Botão de inseto na mesa</div><div class="d">Fica no canto da partida. Ele manda a situação da mesa e um print, e você recebe um código para acompanhar.</div></div></div>
        <div class="step"><div class="n">💬</div><div><div class="t">Discord do Anaheim Hub</div><div class="d">Categoria Simulador: conte o que achou da ranqueada, o que faltou e o que pode melhorar.</div></div></div>
      </div>
      <div class="box"><div class="q">O que ajuda muito</div>Qual deck você usou, o que esperava que acontecesse e o que aconteceu de fato.</div>`,
      p(8),
    ),
    // 9. chamada final
    slideDocument({
      badge: "SIMULADOR · BETA",
      accent: ACCENT,
      css: CSS,
      pager: p(9),
      cta: "Grátis, com a sua conta do Anaheim Hub",
      body: `<div class="sec">Bora?</div>
      <div class="h" style="font-size:70px;">O primeiro lugar está vago</div>
      <div class="sub">Monte o deck, entre na fila e marque o seu nome no ranking da temporada ${TEMPORADA}.</div>
      <div class="url">${SIMULADOR}</div>
      <div class="url alt">${RANKING}</div>`,
    }),
  ];
}

/** arte 9:16 do Story do ranking (vira vídeo com zoom lento pelo renderArticleStory) */
function rankingStoryHtml(): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
  html, body { width: ${REEL_WIDTH}px; height: ${REEL_HEIGHT}px; overflow: hidden; }
  body { background: #020617; color: #f8fafc; padding: 230px 80px 300px; display: flex; flex-direction: column;
    background-image: linear-gradient(rgba(251,191,36,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(251,191,36,0.07) 1px, transparent 1px); background-size: 54px 54px; }
  .badge { align-self: flex-start; border: 3px solid #fbbf24; color: #fbbf24; padding: 10px 22px; font-size: 30px; letter-spacing: 0.22em; font-weight: 800; font-family: monospace; }
  .t { font-size: 110px; font-weight: 900; line-height: 1; text-transform: uppercase; margin-top: 40px; }
  .t b { color: #fbbf24; }
  .s { font-size: 40px; color: #94a3b8; margin-top: 30px; line-height: 1.35; }
  .v { margin-top: 70px; font-size: 230px; font-weight: 900; color: #fbbf24; line-height: 1; }
  .vl { font-size: 34px; letter-spacing: 0.2em; color: #94a3b8; font-family: monospace; text-transform: uppercase; }
  .u { margin-top: auto; background: #fbbf24; color: #020617; text-align: center; font-family: monospace; font-size: 58px; font-weight: 900; padding: 34px; border-radius: 14px; }
  .b { margin-top: 26px; text-align: center; font-size: 30px; letter-spacing: 0.3em; color: #fbbf24; font-family: monospace; }
</style></head><body>
  <div class="badge">SIMULADOR · BETA</div>
  <div class="t">Ranqueada<br/><b>aberta</b></div>
  <div class="s">O primeiro lugar do ranking ainda está vago.</div>
  <div class="v">${RATING_START}</div>
  <div class="vl">seu rating inicial</div>
  <div class="u">${RANKING}</div>
  <div class="b">LINK NA BIO</div>
</body></html>`;
}

function coverInput() {
  return {
    series: "Simulador · Beta",
    title: "Ranqueada aberta",
    subtitle: `Rating ${RATING_START} para todos · ranking por temporada · ${RANKING}`,
    accent: ACCENT,
    cards: [],
    fallbackImage: null as string | null,
  };
}

// ---------- artigo do site ----------

function articleMarkdown(img: { join: string; points: string; rules: string; season: string; ranking: string; beta: string; feedback: string }): string {
  const linhas = PONTOS.map((p) => `| ${p.op}${p.op === RATING_START ? " (igual)" : ""} | ${sign(p.provWin)} | ${sign(p.provLoss)} | ${sign(p.win)} | ${sign(p.loss)} |`).join("\n");
  return `A fila **ranqueada** do simulador do Anaheim Hub está aberta, em **beta**. Ela funciona como a fila online casual, com uma diferença: cada partida mexe no seu **rating**, e os melhores aparecem no [ranking da temporada](/ranking).

Por ser beta, os números e as regras podem ser ajustados com o que vocês contarem. No fim deste artigo explicamos como mandar feedback.

## Como entrar

1. **Entre com a sua conta.** A ranqueada é só para quem tem conta, porque é ela que guarda o seu rating.
2. **Abra o [simulador](/simulador) e escolha o deck**, salvo ou pronto. O deck precisa estar no formato da temporada atual. Hoje, na **${TEMPORADA}**, todas as coleções valem; quando o site tiver rotação, o deckbuilder avisa se alguma carta ficar de fora.
3. **Clique em "Ranqueada (Fila Online)".** Casual e ranqueada têm filas separadas: na ranqueada você só encontra quem também está nela.

![Como entrar na ranqueada](${img.join})

## Como o rating funciona

Todo mundo começa com **${RATING_START}**. Usamos o sistema **Elo**, o mesmo do xadrez: o quanto você ganha ou perde depende do rating do oponente. Vencer alguém mais forte vale mais; perder para alguém mais fraco custa mais.

Para quem está com ${RATING_START}:

| Oponente | Vitória | Derrota | Vitória (depois) | Derrota (depois) |
|---|---|---|---|---|
${linhas}

As duas primeiras colunas valem nas **${PROVISIONAL_GAMES} primeiras partidas da temporada**, quando o rating muda mais rápido para achar o seu nível. A partir da ${PROVISIONAL_GAMES + 1}ª, valem as colunas "depois".

![Quanto vale uma partida](${img.points})

### O que conta e o que não conta

- **Empate** vale meio ponto. Contra alguém com o mesmo rating, não muda nada.
- **Abandonar** a partida, ou deixar o tempo acabar, conta como derrota.
- **Erro do simulador**: se a partida terminar sem vencedor por uma falha nossa, ela não mexe no rating de ninguém.
- Cada partida conta **uma vez só**, mesmo que a conexão caia e volte.

![As regras da contagem](${img.rules})

## Temporadas

O ranking é por temporada. O atual é o da **${TEMPORADA}**. Quando a próxima temporada começar, todo mundo é puxado para perto de ${RATING_START}, a metade do caminho:

${RESET.map((r) => `- ${r.antes} → **${r.depois}**`).join("\n")}

Quem foi bem continua na frente, mas a temporada nova começa disputada. O ranking da temporada anterior fica arquivado e pode ser consultado em [/ranking](/ranking).

![Ranking por temporada](${img.season})

## O ranking

Em [/ranking](/ranking) ficam os 100 melhores da temporada, com rating, pico e vitórias, derrotas e empates. Quem ainda está nas ${PROVISIONAL_GAMES} primeiras partidas aparece como "provisório". O ranking acabou de abrir: o primeiro lugar está em aberto.

![Top 100 ao vivo](${img.ranking})

## Beta: o que testar

Enquanto joga a ranqueada, testa também:

- **As cartas do GD07 em prévia.** As reveladas até agora já funcionam no motor. As marcadas **"Apta\\*"** têm uma parte ainda em revisão, explicada na página de cada carta.
- **A fila casual e o Zero System**, o nosso bot, para treinar antes de valer rating.

![Ajude a testar](${img.beta})

## Como mandar feedback

- **Botão de inseto na mesa.** Fica no canto da partida, para quem está logado. Ele manda a situação da mesa e um print, e você recebe um código (BUG-…) para acompanhar.
- **[Discord do Anaheim Hub](${DISCORD})**, na categoria Simulador: conte o que achou da ranqueada, o que faltou e o que pode melhorar.

O que mais ajuda: qual deck você usou, o que esperava que acontecesse e o que aconteceu de fato.

![Como mandar feedback](${img.feedback})

**Bora? Monte o deck, entre na fila e marque o seu nome no [ranking](/ranking). Conta pra gente no Instagram [@anaheimhub](https://www.instagram.com/anaheimhub/) quem vai ser o primeiro.**`;
}

// ---------- execução ----------

const uploadRoot = path.resolve(process.cwd(), process.env.LOCAL_UPLOAD_DIR || "public/uploads");
const socialDir = path.join(uploadRoot, "social");
const stamp = Date.now();
const file = (name: string) => ({ abs: path.join(socialDir, `social-ranqueada-${stamp}-${name}`), url: `/uploads/social/social-ranqueada-${stamp}-${name}` });

async function main() {
  const prisma = new PrismaClient();
  try {
    fs.mkdirSync(socialDir, { recursive: true });

    // carrossel
    const slides = buildSlides();
    const slideFiles = slides.map((_, i) => file(`${i + 1}.jpg`));
    const done = await renderSlides(slides, slideFiles.map((f) => f.abs));
    // o Chromium da VPS às vezes recusa um screenshot ("Unable to capture screenshot", visto no slide 1 em 22/12):
    // tenta de novo só os que falharam, até 3 vezes, antes de desistir
    for (let attempt = 1; attempt <= 3 && done.some((ok) => !ok); attempt += 1) {
      const failed = done.map((ok, i) => (ok ? -1 : i)).filter((i) => i >= 0);
      console.log(`slides ${failed.map((i) => i + 1).join(", ")} não renderizaram; tentativa ${attempt} de 3`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      const retry = await renderSlides(failed.map((i) => slides[i]), failed.map((i) => slideFiles[i].abs));
      failed.forEach((i, k) => (done[i] = retry[k]));
    }
    if (done.some((ok) => !ok)) throw new Error(`slides que não renderizaram: ${done.map((ok, i) => (ok ? "" : i + 1)).filter(Boolean).join(", ")}`);
    const mediaUrls = slideFiles.map((f) => f.url);
    console.log(`carrossel: ${mediaUrls.length} slides`);

    // capa larga do artigo (sem cartas: a capa do carrossel entra à direita)
    const coverDir = path.join(uploadRoot, "capas-site");
    fs.mkdirSync(coverDir, { recursive: true });
    const coverName = `ranqueada-${stamp}.jpg`;
    const slide1 = `data:image/jpeg;base64,${fs.readFileSync(slideFiles[0].abs).toString("base64")}`;
    const [coverOk] = await renderSlides([articleWideCoverHtml({ ...coverInput(), fallbackImage: slide1 })], [path.join(coverDir, coverName)], {
      width: WIDE_COVER_WIDTH,
      height: WIDE_COVER_HEIGHT,
    });
    const coverImage = coverOk ? `/uploads/capas-site/${coverName}` : mediaUrls[0];
    console.log(`capa larga: ${coverOk ? "sim" : "não (usa o slide 1)"}`);

    // artigo
    const author = await prisma.user.findFirst({ where: { role: UserRole.ADMIN }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!author) throw new Error("sem usuário admin para assinar o artigo");
    const contentMd = articleMarkdown({
      join: mediaUrls[1],
      points: mediaUrls[2],
      rules: mediaUrls[3],
      season: mediaUrls[4],
      ranking: mediaUrls[5],
      beta: mediaUrls[6],
      feedback: mediaUrls[7],
    });
    const excerpt = `A fila ranqueada do simulador abriu em beta: rating Elo a partir de ${RATING_START}, ranking por temporada e filas separadas da casual. Veja quanto vale cada partida, o que conta e como mandar feedback.`;
    const articleData = {
      title: ARTICLE_TITLE,
      excerpt,
      contentMd,
      coverImage,
      aiDraft: false,
      tags: ["instagram", "simulador", "ranqueada"],
      postType: PostType.NEWS,
      status: PostStatus.PUBLISHED,
    };
    const existingArticle = await prisma.post.findUnique({ where: { slug: SLUG }, select: { id: true } });
    const article = existingArticle
      ? await prisma.post.update({ where: { id: existingArticle.id }, data: articleData, select: { id: true, slug: true } })
      : await prisma.post.create({ data: { ...articleData, slug: SLUG, authorId: author.id, publishedAt: new Date() }, select: { id: true, slug: true } });
    const base = socialPublicAppUrl();
    const link = instagramShortLink(base, article.slug);
    console.log(`artigo: /articles/${article.slug} ${existingArticle ? "atualizado" : "criado"}`);

    // stories: artigo novo no site + chamada para o ranking
    const storyArticle = { title: ARTICLE_TITLE, kind: "NOVIDADE", coverUrl: `${base}${coverImage}`, articleUrl: link };
    const story1 = file("story1.mp4");
    const s1 = await renderArticleStory(storyArticle, story1.abs);
    const rankArt = file("story-ranking.jpg");
    const [rankOk] = await renderSlides([rankingStoryHtml()], [rankArt.abs], { width: REEL_WIDTH, height: REEL_HEIGHT });
    const rankDataUri = rankOk ? `data:image/jpeg;base64,${fs.readFileSync(rankArt.abs).toString("base64")}` : "";
    const story2 = file("story2.mp4");
    const s2 = rankDataUri
      ? await renderArticleStory({ title: "Ranqueada aberta: o primeiro lugar está vago", kind: "RANKING", articleUrl: RANKING, storyImageUrl: rankDataUri }, story2.abs)
      : { videoOk: false };
    console.log(`stories: artigo ${s1.videoOk ? "sim" : "não"} · ranking ${s2.videoOk ? "sim" : "não"}`);
    const storyVideos = [s1.videoOk ? story1.url : null, s2.videoOk ? story2.url : null].filter((u): u is string => !!u);

    // post do carrossel
    const text = caption(link);
    const problems = captionProblems(text);
    if (problems.length) throw new Error(problems.join(" "));
    const facts = [
      `Rating inicial ${RATING_START}; Elo com K 40 nas ${PROVISIONAL_GAMES} primeiras partidas da temporada e 24 depois`,
      ...PONTOS.map((p) => `Com ${RATING_START} contra ${p.op}: vitória ${sign(p.provWin)}, derrota ${sign(p.provLoss)} (depois ${sign(p.win)} / ${sign(p.loss)})`),
      `Reset parcial na temporada nova: ${RESET.map((r) => `${r.antes}→${r.depois}`).join(", ")}`,
    ];
    const sources = [
      { label: "Simulador do Anaheim Hub", url: "/simulador" },
      { label: "Ranking da ranqueada", url: "/ranking" },
      { label: "Discord do Anaheim Hub", url: DISCORD },
    ];
    const altTexts = [
      "Capa: Ranqueada aberta no simulador do Anaheim Hub, em beta, com rating inicial 1000",
      "Como entrar: entre com a conta, escolha o deck e clique em Ranqueada (Fila Online)",
      "Tabela: quantos pontos de rating vale uma vitória ou derrota contra oponentes de 1200, 1000 e 800",
      "Regras da contagem: partidas provisórias, empate, abandono e erro do simulador",
      "Temporadas: exemplos do reset parcial do rating na troca de temporada",
      "Ranking: top 100 da temporada com rating, pico e a tag provisório",
      "Beta: teste também as cartas do GD07 em prévia e a fila casual com o Zero System",
      "Feedback: botão de inseto na mesa e o Discord do Anaheim Hub",
      "Chamada final: anaheimhub.com/simulador e anaheimhub.com/ranking",
    ];
    const carrosselData = {
      type: SocialPostType.ARTICLE,
      status: SocialPostStatus.APPROVED,
      title: TITLE,
      caption: text,
      imageUrl: mediaUrls[0],
      mediaUrls,
      scheduledFor: CARROSSEL_AT,
      approvedAt: new Date(),
      articleId: article.id,
      slotKey: SLOT_CARROSSEL,
      publishError: null,
      rejectedReason: null,
      metadata: JSON.stringify({
        hashtags: HASHTAGS,
        hook: "🏆 A RANQUEADA ABRIU! (beta)",
        cta: `Ranking ao vivo: ${RANKING}`,
        facts,
        sources,
        altTexts,
        coverSubtitle: coverInput().subtitle,
        articleSlug: article.slug,
        storyArticle,
        storyVideoUrl: storyVideos[0] ?? null,
        storyEnabled: storyVideos.length > 0,
        storyTitle: "NOVIDADE NO SITE",
        extraStoryVideoUrls: storyVideos.slice(1),
        avulso: "ranqueada",
      }),
    };
    const existing = await prisma.socialMediaPost.findUnique({ where: { slotKey: SLOT_CARROSSEL }, select: { id: true, status: true } });
    if (existing?.status === SocialPostStatus.PUBLISHED) console.log("carrossel: já publicado, não mexi");
    else if (existing) await prisma.socialMediaPost.update({ where: { id: existing.id }, data: carrosselData });
    else await prisma.socialMediaPost.create({ data: carrosselData });
    console.log(`carrossel aprovado para ${CARROSSEL_AT.toISOString()} · legenda ${text.length} caracteres · ${storyVideos.length} stories`);

    // Reel de dados: post à parte, no dia seguinte
    const max = Math.max(...PONTOS.map((p) => p.provWin));
    const reelInput: DataReelInput = {
      badge: "RANQUEADA · BETA",
      title: "Quanto vale uma vitória?",
      subtitle: `Com ${RATING_START} de rating, nas ${PROVISIONAL_GAMES} primeiras partidas`,
      bars: PONTOS.map((p) => ({
        label: `Contra ${p.op}`,
        value: p.provWin / max,
        display: sign(p.provWin),
        delta: { text: `derrota ${sign(p.provLoss)}`, tone: "down" as const },
      })),
      footnote: `Depois de ${PROVISIONAL_GAMES} partidas: ${PONTOS.map((p) => sign(p.win)).join(", ")}. Empate vale meio ponto.`,
      cta: "Entre na ranqueada",
      url: RANKING,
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
        type: SocialPostType.ARTICLE,
        status: SocialPostStatus.APPROVED,
        title: "Ranqueada: quanto vale uma vitória (Reel)",
        caption: reelText,
        imageUrl: reelCover.url,
        mediaUrls: [reelVideo.url],
        scheduledFor: REEL_AT,
        approvedAt: new Date(),
        articleId: article.id,
        slotKey: SLOT_REEL,
        publishError: null,
        rejectedReason: null,
        metadata: JSON.stringify({ mediaKind: "REEL", videoUrl: reelVideo.url, dataReel: true, hashtags: HASHTAGS, facts, sources, articleSlug: article.slug, avulso: "ranqueada" }),
      };
      const existingReel = await prisma.socialMediaPost.findUnique({ where: { slotKey: SLOT_REEL }, select: { id: true, status: true } });
      if (existingReel?.status === SocialPostStatus.PUBLISHED) console.log("Reel: já publicado, não mexi");
      else if (existingReel) await prisma.socialMediaPost.update({ where: { id: existingReel.id }, data: reelData });
      else await prisma.socialMediaPost.create({ data: reelData });
      console.log(`Reel: aprovado para ${REEL_AT.toISOString()}`);
    }
    console.log(`prévia: ${base}/articles/${article.slug}`);
  } finally {
    await prisma.$disconnect();
  }
}

/** prévia local (sem banco): desenha os slides, a capa larga e a arte 9:16 do ranking; imprime as legendas */
async function preview(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const slides = buildSlides();
  await renderSlides(slides, slides.map((_, i) => path.join(dir, `slide-${i + 1}.jpg`)));
  const slide1 = `data:image/jpeg;base64,${fs.readFileSync(path.join(dir, "slide-1.jpg")).toString("base64")}`;
  await renderSlides([articleWideCoverHtml({ ...coverInput(), fallbackImage: slide1 })], [path.join(dir, "capa-site.jpg")], { width: WIDE_COVER_WIDTH, height: WIDE_COVER_HEIGHT });
  await renderSlides([rankingStoryHtml()], [path.join(dir, "story-ranking.jpg")], { width: REEL_WIDTH, height: REEL_HEIGHT });
  const link = `anaheimhub.com/ig/${SLUG}`;
  const c = caption(link);
  const r = reelCaption(link);
  fs.writeFileSync(path.join(dir, "legendas.txt"), `CARROSSEL (${c.length} caracteres)\n\n${c}\n\n---\n\nREEL (${r.length} caracteres)\n\n${r}\n`);
  fs.writeFileSync(path.join(dir, "artigo.md"), articleMarkdown({ join: "slide-2.jpg", points: "slide-3.jpg", rules: "slide-4.jpg", season: "slide-5.jpg", ranking: "slide-6.jpg", beta: "slide-7.jpg", feedback: "slide-8.jpg" }));
  console.log(`prévia em ${dir}: legenda ${c.length} / reel ${r.length} caracteres; problemas: ${[...captionProblems(c), ...captionProblems(r)].join(" ") || "nenhum"}`);
}

(process.env.RANQUEADA_PREVIEW ? preview(process.env.RANQUEADA_PREVIEW) : main()).catch((err) => {
  console.error("falhou:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
