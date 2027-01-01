import "dotenv/config";

import bcrypt from "bcryptjs";
import cors from "cors";
import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import crypto from "node:crypto";
import { createServer } from "node:http";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { PrismaClient, UserRole, Prisma, CardLanguage, CardType, SetKind, TaxonomyKind, CardRelationType, HostedEventStatus, HostedEventRoundStatus, HostedEventMatchResult, TournamentTier, PostStatus, PostType, BinderItemTag } from "@prisma/client";
import { OAuth2Client } from "google-auth-library";
import { PUBLIC_USER_SELECT } from "./publicUser.ts";
import { normalizePostTags } from "../src/lib/postTags.ts";
import { safeImageSrc } from "../src/lib/safeImageSrc.ts";
import { sortLatestSetFirst, sortNewestFirstByCode, type SetReleaseDates } from "./cardsNewestOrder.ts";
import { resolvePublicAppUrl as resolvePublicAppUrlFrom } from "./publicAppUrl.ts";
import { apiRateLimitOptions } from "./apiRateLimit.ts";
import { IMAGE_EXTENSION_BY_TYPE, sniffImageType, type SniffedImageType } from "./imageSniff.ts";
import { tournamentCreateSchema, tournamentUpdateSchema } from "./tournamentInput.ts";
import { tournamentListLimit } from "./tournamentsList.ts";
import { parseCardEffects } from "../src/lib/gundam-card-effects.ts";
import { EFFECT_KEYWORDS, TRIGGER_KEYWORDS, keywordFilterName } from "../src/lib/cardKeywords.ts";
import { canonicalSeriesName } from "../src/lib/seriesNames.ts";
import { LATEST_SEASON, normalizeSeasonCode } from "../src/lib/seasons.ts";
import { isDeckLayoutEmpty, sanitizeDeckLayout } from "../src/lib/deck-layout.ts";
import { DECK_MAIN_SIZE, DECK_RESOURCE_SIZE, DECK_MAX_COLORS, DECK_MAX_COPIES_DEFAULT, NON_STATS_SECTIONS, computeDeckLegality, type DeckLegalityData } from "../src/lib/deck-legality.ts";
import { buildSt01DeckList } from "../src/modules/simulator/fixtures/st01Deck.ts";
import { buildSt02DeckList } from "../src/modules/simulator/fixtures/st02Deck.ts";
import { buildSt03DeckList } from "../src/modules/simulator/fixtures/st03Deck.ts";
import { buildSt04DeckList } from "../src/modules/simulator/fixtures/st04Deck.ts";
import { buildSt05DeckList } from "../src/modules/simulator/fixtures/st05Deck.ts";
import { GD01_TEST_DECKS } from "../src/modules/simulator/fixtures/gd01TestDecks.ts";
import { META_DECKS_GD02_ERA } from "../src/modules/simulator/fixtures/metaDecksGd02Era.ts";
import { GD03_TEST_DECKS } from "../src/modules/simulator/fixtures/gd03Decks.ts";
import { GD04_TEST_DECKS } from "../src/modules/simulator/fixtures/gd04Decks.ts";
import { ST09_DECKS } from "../src/modules/simulator/fixtures/st09Decks.ts";
import { GD05_DECKS } from "../src/modules/simulator/fixtures/gd05Decks.ts";
import { ST10_TEST_DECKS } from "../src/modules/simulator/fixtures/st10Decks.ts";
import { EB01_TEST_DECKS } from "../src/modules/simulator/fixtures/eb01Decks.ts";
import { ST11_TO_14_DECKS } from "../src/modules/simulator/fixtures/st11to14Decks.ts";
import { GD06_TEST_DECKS } from "../src/modules/simulator/fixtures/gd06Decks.ts";
import { TEST_VER_DECKS } from "../src/modules/simulator/fixtures/testVerDecks.ts";
import { validateDeckPayload, checkUserDeckSimulatorCoverage } from "./deckCoverageGate.ts";
import { gzipJson } from "./jsonCompression.ts";
import {
  computeSwissStandings,
  generateSwissPairings,
  generateTopCutBracket,
  type SwissParticipant,
  type SwissMatch,
  type SwissMatchResult,
  type GeneratedPairing,
  type TopCutBracket,
} from "./services/swissTournamentEngine.ts";
import type { DeckList } from "../src/modules/simulator/engine/setup.ts";
import type { PlayerAction } from "../src/modules/simulator/engine/actions.ts";
import type { PlayerId } from "../src/modules/simulator/engine/types.ts";
import {
  applyAction,
  claimAbandonWin,
  createMatch,
  decisionOwner,
  getMatch,
  joinMatch,
  joinQueue,
  leaveQueue,
  listMatches,
  loadMatch,
  matchViewFor,
  MatchError,
  queueStatusFor,
  reportSituation,
  resignMatch,
  seatFor,
  setAutoPass,
  setBotTurnSink,
  sceneWaitMsFor,
  setScenePace,
  setScenePacingEnabled,
  setBugReportSink,
  setMatchPersistence,
  setMatchLogSink,
  touchPresence,
  submitSideboard,
  generateBugShortCode,
  collectCardsInvolved,
  publicDeckKeys,
  type StoredMatch,
} from "../src/modules/simulator/server/matchStore.ts";
import { viewStateFor } from "../src/modules/simulator/engine/viewState.ts";
import { buildBattleLog } from "../src/modules/simulator/ui/battleLog.ts";
import { removeBugReportFromDisk, saveBugReportToDisk } from "./services/bugReportDiskService.ts";
import { hydrateMatch } from "../src/modules/simulator/server/hydrateMatch.ts";
import {
  createTrainingMatch,
  resolveZeroCounter,
  SIM_BOT_USER_ID,
  TrainingMatchError,
} from "../src/modules/simulator/server/trainingMatch.ts";
import {
  getTacticalTelemetry,
  analyzeDeckConsistency,
  consultZeroTerminalRAG,
} from "./services/zeroTerminalService.ts";
import {
  buildDeckListFromUserDeck,
  UserDeckSimulatorError,
} from "../src/modules/simulator/content/userDeckBuilder.ts";
import { isValidatedDeck, VALIDATED_DECKS } from "../src/modules/simulator/content/validatedDecks.ts";
import { driveBotTurn, sceneAwareThinkDelay } from "../services/sim-bot/driveBotTurn.mjs";
import { isScenePace } from "../src/modules/simulator/scene/sceneTiming.ts";
import { ZERO_COUNTER_MATCHUPS } from "../src/modules/simulator/fixtures/zeroCounterMatchups.ts";
import {
  buildGithubDispatchRequest,
  canSubmitBugReport,
  createBugReportRateLimiter,
} from "../src/modules/simulator/server/bugReport.ts";
import {
  computeSimulatorMetaStats,
  computeSimulatorCardStats,
} from "../src/modules/simulator/server/matchStats.ts";
import { attachSimulatorSocket } from "./simulatorSocket.ts";
import { attachSimulatorArena4pSocket } from "./simulatorSocket4p.ts";
import { cardStatusRouter, playabilityWhere } from "./routes/cardStatus.ts";
import {
  getMetaArchetypes,
  getArchetypeBreakdown,
  getMetaRecommendations,
  fetchEligibleDecks,
} from "./metaAnalyticsService.ts";
import { getPowerRankingsWithProvenance, getMatchupMatrix, getWeeklyTrends } from "./tournamentIntelligenceService.ts";
import { getMetagameStats, parseMetagameSource } from "./metagameTrendsService.ts";
import { getAvailableFormats, getFormatMetaBreakdown, getFormatsEvolution } from "./seasonFormatMetaService.ts";
import { runZeroForesightSimulationCached } from "./services/zeroForesightService.ts";
import { getRegionalMetagame } from "./services/regionalMetaService.ts";
import { engineShaFromEnv } from "./engineSha.ts";
import { purgeStaleSimulatorMatches, SIMULATOR_MATCH_PURGE_INTERVAL_MS } from "./simulatorMatchCleanup.ts";
import { getVedaIndex, invalidateVedaIndex, registerVedaRoutes } from "./vedaService.ts";
import { archetypeRows, player as vedaPlayer } from "./vedaCore.ts";
import { registerAdminDashboardRoutes } from "./routes/adminDashboardRoutes.ts";
import { registerSupporterRoutes } from "./routes/supporterRoutes.ts";
import { registerCardTrashRoutes } from "./routes/cardTrashRoutes.ts";
import { registerPlayerPrivacyRoutes } from "./routes/playerPrivacyRoutes.ts";
import { registerAdminInboxRoutes } from "./routes/adminInboxRoutes.ts";
import { registerInstructorDeskRoutes } from "./routes/instructorDeskRoutes.ts";
import { registerPilotReportRoutes } from "./routes/pilotReportRoutes.ts";
import { resizedUploads, resizeRateLimit } from "./imageResize.ts";
import { NO_CARD, resolveRulingCard, rulingFields, withRulingCard } from "./rulingCardLink.ts";
import { opponentMatchesOf, tallyByOpponentArchetype, type OpponentArchetypeRow, type OpponentMatch } from "./cardMatchupStats.ts";
import { invalidateRulesIndex, registerRulesAssistantRoutes } from "./routes/rulesAssistantRoutes.ts";
import { registerDiscordLinkRoutes } from "./routes/discordLinkRoutes.ts";
import { normalizeUserTags } from "../src/lib/supporters.ts";
import { registerSocialRoutes } from "./routes/socialRoutes.ts";
import { registerDiscordInteractionRoute } from "./routes/discordInteractionRoute.ts";
import { registerArticleSocialRoutes } from "./routes/articleSocialRoutes.ts";
import { NO_ROTATION, formatIssues, formatIssuesMessage, hasRotation, normalizeLegalSetCodes, type FormatIssue, type FormatRule } from "../src/lib/format-rotation.ts";
import { registerArticleAdminRoutes } from "./routes/articleAdminRoutes.ts";
import { attachSocialSocket } from "./socialSocket.ts";
import { createMailer, registerAuthEmailRoutes, sendVerificationEmail, validatePasswordRequirements } from "./authEmailService.ts";
import { recaptchaVerifier } from "./recaptchaService.ts";
import { applyRankedResult, OPEN_SEASON, PROVISIONAL_GAMES, rankedMatchSummary, seasonStartRating } from "./rankedRating.ts";
import { captureServerError, initServerErrorMonitoring } from "./errorMonitoring.ts";
import { createAuth, type AuthPayload, type RequestWithUser } from "./auth.ts";
import { prismaWhereGuardExtension, whereGuardMode } from "./prismaWhereGuard.ts";
import { createHtmlBodyLoader, createHtmlDetailLoaders, registerHtmlPages } from "./routes/htmlPages.ts";
import { registerInstagramLinkRoutes } from "./routes/instagramLinkRoutes.ts";
import { createSitemapRefresher, renderSitemap, sitemapEntries } from "./sitemap.ts";
import { articlePaths, onPublicContentChanged, publicContentChanged } from "./seoRefresh.ts";
import { sendServerError } from "./httpErrors.ts";

// A extensão só observa os argumentos (não muda o formato do cliente), por isso o cast mantém o tipo PrismaClient
// que as rotas e os serviços recebem.
const prisma = new PrismaClient().$extends(
  prismaWhereGuardExtension({
    mode: whereGuardMode(process.env),
    report: (message) => {
      console.warn(message);
      captureServerError(new Error(message), "prisma-where-undefined");
    },
  }),
) as unknown as PrismaClient;

// docs/23 — persistência da partida do Simulador (write-through no Supabase).
// O `matchStore` segue com o Map em memória como cache; isto é só o backup que
// deixa a partida sobreviver a restart/deploy/idle do Render.
setMatchPersistence({
  async upsert(m: StoredMatch) {
    const data = {
      state: m.state as unknown as Prisma.InputJsonValue,
      seats: m.seats as unknown as Prisma.InputJsonValue,
      deckKeys: m.deckKeys as unknown as Prisma.InputJsonValue,
      version: m.version,
      phase: m.state.phase,
      turnDeadlineAt: m.turnDeadlineAt != null ? BigInt(m.turnDeadlineAt) : null,
      lastSeenAt: m.lastSeenAt as unknown as Prisma.InputJsonValue,
      gameOver: m.state.gameOver ? (m.state.gameOver as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      // "partida acabou" é o status, não o `gameOver` do jogo: numa Bo3 o jogo 1 termina mas a série segue
      // (SIDEBOARDING) — com `finishedAt` a limpeza apagaria a série no meio (server/simulatorMatchCleanup.ts)
      finishedAt: (m.matchStatus ?? (m.state.gameOver ? "FINISHED" : null)) === "FINISHED" ? new Date() : null,
    } as unknown as Prisma.SimulatorMatchUpdateManyMutationInput;
    // `persist()` no matchStore é fire-and-forget — dois writes rápidos podem
    // resolver fora de ordem no Postgres. O guard `version <= m.version` garante
    // que uma escrita mais antiga (version menor) nunca sobrescreva uma mais
    // nova já gravada. `<=` (não `<`) porque ping/auto-pass persistem sem bumpar
    // a version — esses reescrevem a mesma version de propósito.
    const updated = await prisma.simulatorMatch.updateMany({
      where: { id: m.id, version: { lte: m.version } },
      data,
    });
    if (updated.count === 0) {
      await prisma.simulatorMatch
        .create({ data: { id: m.id, ...data } as unknown as Prisma.SimulatorMatchCreateInput })
        .catch((e) => {
          // P2002 = a linha já existe com version MAIOR (write fora de ordem) — ignora
          if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") throw e;
        });
    }
  },
  async load(id: string): Promise<StoredMatch | null> {
    const row = await prisma.simulatorMatch.findUnique({ where: { id } });
    if (!row) return null;
    return {
      id: row.id,
      // valida o blob antes de devolver pro motor (docs/44 Fase 3 §5.1) — um
      // `state` corrompido/adulterado vira erro aqui e `loadMatch` trata como
      // "partida não encontrada" em vez de explodir dentro do `applyPlayerAction`.
      state: hydrateMatch(row.state),
      seats: row.seats as StoredMatch["seats"],
      deckKeys: row.deckKeys as StoredMatch["deckKeys"],
      version: row.version,
      turnDeadlineAt: row.turnDeadlineAt != null ? Number(row.turnDeadlineAt) : null,
      lastSeenAt: row.lastSeenAt as StoredMatch["lastSeenAt"],
    };
  },
  async remove(id: string) {
    await prisma.simulatorMatch.delete({ where: { id } }).catch(() => {});
  },
});

// docs/44 Fase 3 §5.1 — captura de bug report do Simulador. O `matchStore`
// monta o `draft` (GameState congelado + battleLog + cartas em jogo); aqui a
// gente grava o `SimulatorBugReport` e dispara o `repository_dispatch` que
// acorda o workflow de triagem (Wave 3). Sem `GH_DISPATCH_TOKEN` o dispatch é
// só pulado — a gravação continua valendo (o workflow ainda nem existe).
const GH_DISPATCH_TOKEN = process.env.GH_DISPATCH_TOKEN || "";
const GH_DISPATCH_REPO = process.env.GH_DISPATCH_REPO || "WillenWorks/portal-gundam-tcg-br";
const BUG_REPORT_SHORTCODE_RETRIES = 5;

async function fireBugReportDispatch(shortCode: string) {
  const dispatch = buildGithubDispatchRequest(shortCode, { token: GH_DISPATCH_TOKEN, repo: GH_DISPATCH_REPO });
  if (!dispatch) {
    console.warn(`[SIMULADOR][BUG-REPORT ${shortCode}] dispatch pulado (sem GH_DISPATCH_TOKEN)`);
    return;
  }
  try {
    const resp = await fetch(dispatch.url, { method: "POST", headers: dispatch.headers, body: dispatch.body });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => "");
      console.warn(`[SIMULADOR][BUG-REPORT ${shortCode}] repository_dispatch respondeu ${resp.status}: ${detail}`);
    }
  } catch (err) {
    console.warn(`[SIMULADOR][BUG-REPORT ${shortCode}] repository_dispatch falhou:`, err instanceof Error ? err.message : err);
  }
}

setBugReportSink(async (draft) => {
  let shortCode = draft.shortCode;
  for (let attempt = 0; attempt < BUG_REPORT_SHORTCODE_RETRIES; attempt += 1) {
    try {
      await prisma.simulatorBugReport.create({
        data: {
          shortCode,
          matchId: draft.matchId,
          reporterId: draft.reporterId,
          seat: draft.seat,
          note: draft.note ?? null,
          engineVersion: draft.engineVersion,
          gameState: draft.gameState as unknown as Prisma.InputJsonValue,
          battleLog: draft.battleLog as unknown as Prisma.InputJsonValue,
          lastAction: draft.lastAction ? (draft.lastAction as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
          cardsInvolved: draft.cardsInvolved,
        },
      });
      // dispatch é fire-and-forget: nunca derruba o report (o gate da Wave 3
      // é justamente "o workflow ainda não existe").
      void fireBugReportDispatch(shortCode);
      return { shortCode };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        shortCode = generateBugShortCode(); // colisão no índice único — regera e tenta de novo
        continue;
      }
      throw err;
    }
  }
  throw new Error("não foi possível gerar um shortCode único para o bug report");
});

// docs/44 Fase 2 §10.2 — modo treino solo. Quando o motor autoritativo fica com
// a vez no assento do bot, o `matchStore` chama este sink.
// 1. Registra o turno no Postgres (`SimulatorBotTurn`) para rastreabilidade/telemetria.
// 2. Se SIM_BOT_EXTERNAL_WORKER === "true", delega a execução ao worker dedicado.
// 3. Por padrão, para que o modo treino solo funcione imediatamente em produção e dev
//    sem requerer múltiplos contêineres, o servidor executa o turno do bot de forma assíncrona
//    no background após um pequeno delay (450ms) que simula o tempo de raciocínio da IA.
const activeBotTurns = new Set<string>();

// spec simulador-cadencia-de-mesa — o servidor conta a cena de cada jogada (o bot espera, o prazo começa depois dela).
// `SIM_SCENE_PACING=off` no PM2 volta ao ritmo antigo sem deploy de código.
setScenePacingEnabled(process.env.SIM_SCENE_PACING !== "off");

setBotTurnSink(({ matchId, seat, level }) => {
  void (async () => {
    try {
      const existing = await prisma.simulatorBotTurn.findFirst({
        where: { matchId, status: { in: ["pending", "processing"] } },
        select: { id: true },
      });
      if (!existing) {
        await prisma.simulatorBotTurn.create({ data: { matchId, seat } });
      }
    } catch {
      /* segue mesmo se houver lentidão no banco */
    }

    if (process.env.SIM_BOT_EXTERNAL_WORKER === "true") {
      return;
    }

    if (activeBotTurns.has(matchId)) return;

    setTimeout(async () => {
      if (activeBotTurns.has(matchId)) return;
      activeBotTurns.add(matchId);

      try {
        await loadMatch(matchId);
        let turnIterations = 0;
        while (turnIterations < 15) {
          turnIterations++;
          const currentMatch = getMatch(matchId);
          if (!currentMatch || currentMatch.state.gameOver || decisionOwner(currentMatch.state) !== seat) break;

          await driveBotTurn({
            initialState: currentMatch.state,
            seat,
            level: (level as "facil" | "normal" | "dificil") || "normal",
            seed: Math.floor(Math.random() * 1_000_000),
            // espera a cena da jogada anterior terminar na tela e então "pensa" 1–2s antes de cada ação
            beforeCommit: sceneAwareThinkDelay(() => sceneWaitMsFor(matchId)),
            commit: async (action: unknown) => applyAction(matchId, SIM_BOT_USER_ID, action as never).state,
          });
        }

        await prisma.simulatorBotTurn.updateMany({
          where: { matchId, status: { in: ["pending", "processing"] } },
          data: { status: "done" },
        }).catch(() => {});
      } catch (err) {
        console.warn(`[SIMULADOR] erro no turno do bot para ${matchId}:`, err instanceof Error ? err.message : err);
        await prisma.simulatorBotTurn.updateMany({
          where: { matchId, status: { in: ["pending", "processing"] } },
          data: { status: "failed", error: err instanceof Error ? err.message : String(err) },
        }).catch(() => {});
      } finally {
        activeBotTurns.delete(matchId);
      }
    }, 450);
  })().catch((err) => {
    console.warn(`[SIMULADOR] falha ao enfileirar turno do bot ${matchId}:`, err instanceof Error ? err.message : err);
  });
});

// Gravação analítica e de treino para partidas finalizadas no Simulador.
// Fire-and-forget: assíncrono, nunca bloqueia o motor; idempotente por matchId unique.
setMatchLogSink((log) => {
  // Ranqueada (server/rankedRating.ts): Elo da temporada atual; idempotente por partida. Separada do log de treino:
  // uma falha ao gravar o log não pode tirar a contagem do jogador.
  if (log.mode === "ranked") {
    void (async () => {
      const seasonCode = (await loadFormatRule()).seasonCode ?? OPEN_SEASON;
      const result = await applyRankedResult(
        prisma,
        { matchId: log.matchId, playerAId: log.playerAId, playerBId: log.playerBId, winner: log.winner, winReason: log.winReason },
        seasonCode,
      );
      if (!result.applied && result.reason !== "already_applied") console.info(`[SIMULADOR][RANQUEADA] partida ${log.matchId} não contou: ${result.reason}`);
    })().catch((err) => {
      console.error(`[SIMULADOR][RANQUEADA] falha ao contar a partida ${log.matchId}:`, err instanceof Error ? err.message : err);
    });
  }
  void (async () => {
    await prisma.simulatorMatchLog.upsert({
      where: { matchId: log.matchId },
      update: {},
      create: {
        matchId: log.matchId,
        mode: log.mode,
        deckKeyA: log.deckKeyA ?? null,
        deckKeyB: log.deckKeyB ?? null,
        deckA: log.deckA ? (log.deckA as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        deckB: log.deckB ? (log.deckB as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        playerAId: log.playerAId ?? null,
        playerBId: log.playerBId ?? null,
        // `winner: null` = sem vencedor (ex. GAME_OVER por trigger_loop_guard); coluna é NOT NULL.
        winner: log.winner ?? "draw",
        winReason: log.winReason,
        turns: log.turns,
        durationMs: log.durationMs ?? null,
        seed: BigInt(log.seed),
        engineVersion: log.engineVersion ?? null,
        actions: log.actions as unknown as Prisma.InputJsonValue,
        createdAt: new Date(log.createdAt),
      },
    });
  })().catch((err) => {
    console.warn(`[SIMULADOR][MATCH-LOG] falha ao gravar log da partida ${log.matchId}:`, err instanceof Error ? err.message : err);
  });
});

const app = express();
// A API roda atrás do nginx na mesma máquina: confia só no proxy local, para que `req.ip` seja o IP do
// visitante (vindo do X-Forwarded-For que o nginx acrescenta). Sem isto, todo mundo aparecia como
// 127.0.0.1 e os limites de tentativa por IP (login com Google, redefinir senha) eram um balde só para o
// site inteiro.
app.set("trust proxy", "loopback");
app.disable("x-powered-by");
// limite por IP de toda a /api, antes de qualquer rota (ver apiRateLimit.ts)
app.use(rateLimit(apiRateLimitOptions()));
// O robô do Google precisa chamar a API para montar as páginas (o robots.txt não bloqueia mais /api/), mas o JSON
// em si não deve aparecer na busca.
app.use("/api", (_req, res, next) => {
  res.setHeader("X-Robots-Tag", "noindex");
  next();
});

// Log das requisições da API que valem olhar: erro 5xx ou mais de 1,5 s. Uma linha JSON por requisição,
// com um id que também vai no cabeçalho X-Request-Id (dá para casar a reclamação de alguém com o log).
// Sem query string, IP, usuário ou corpo.
const SLOW_REQUEST_MS = 1500;
app.use((req, res, next) => {
  if (!req.path.startsWith("/api/")) return next();
  const started = process.hrtime.bigint();
  const id = crypto.randomUUID().slice(0, 8);
  res.setHeader("X-Request-Id", id);
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    if (res.statusCode >= 500 || ms >= SLOW_REQUEST_MS) {
      console.log(JSON.stringify({ t: new Date().toISOString(), tipo: res.statusCode >= 500 ? "erro" : "lenta", id, metodo: req.method, rota: req.path, status: res.statusCode, ms: Math.round(ms) }));
    }
  });
  next();
});
const PORT = Number(process.env.API_PORT ?? 8787);
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const INSECURE_JWT_SECRET_PLACEHOLDER = "change-this-secret";
// O placeholder acima está documentado publicamente no .env.example — se `JWT_SECRET`
// não for setado (ou continuar exatamente igual ao placeholder) em produção, qualquer
// um consegue forjar um JWT com `role: ADMIN` usando esse valor conhecido. Falha o boot
// cedo em vez de subir a API vulnerável (mesmo padrão do check de schema em boot()).
if (IS_PRODUCTION && (!process.env.JWT_SECRET || process.env.JWT_SECRET === INSECURE_JWT_SECRET_PLACEHOLDER)) {
  console.error("Falha ao iniciar API: JWT_SECRET não está definido (ou está igual ao placeholder inseguro do .env.example) em produção.");
  console.error("Defina uma JWT_SECRET forte e única (NODE_ENV=production) antes de subir o servidor.");
  process.exit(1);
}
const JWT_SECRET = process.env.JWT_SECRET || INSECURE_JWT_SECRET_PLACEHOLDER;
const uploadRootDir = path.resolve(process.cwd(), process.env.LOCAL_UPLOAD_DIR || "public/uploads");
const cardUploadDir = path.join(uploadRootDir, "cards");
fs.mkdirSync(cardUploadDir, { recursive: true });

const STORAGE_DRIVER = (process.env.STORAGE_DRIVER || "local").toLowerCase();
const PUBLIC_APP_URL = (process.env.PUBLIC_APP_URL || process.env.VITE_PUBLIC_APP_URL || "").replace(/\/$/, "");
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SUPABASE_STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "card-images";
const SUPABASE_STORAGE_PUBLIC_BASE_URL = (process.env.SUPABASE_STORAGE_PUBLIC_BASE_URL || "").replace(/\/$/, "");
const MAX_IMAGE_UPLOAD_MB = Number(process.env.MAX_IMAGE_UPLOAD_MB || 8);

// Sem ALLOWED_ORIGINS configurado (ambiente local), fica aberto — igual sempre foi.
// Em produção, define a lista (separada por vírgula) com o domínio real do front-end,
// senão o navegador bloqueia as chamadas antes mesmo de chegar aqui.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean);
// Em produção, CORS aberto (refletindo qualquer Origin) é perigoso — falha o boot se
// ALLOWED_ORIGINS não estiver configurado, em vez de logar e subir mesmo assim.
if (IS_PRODUCTION && allowedOrigins.length === 0) {
  console.error("Falha ao iniciar API: ALLOWED_ORIGINS não está definido em produção — o CORS ficaria aberto para qualquer origem.");
  console.error("Defina ALLOWED_ORIGINS com o(s) domínio(s) real(is) do front-end (separados por vírgula) antes de subir o servidor.");
  process.exit(1);
}
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
// botões do Discord (aprovar post do Instagram): corpo cru para a assinatura — por isso antes do express.json
registerDiscordInteractionRoute(app, prisma);
app.use(express.json({ limit: "4mb" }));
app.use(gzipJson());

// Cache curto da listagem SEM paginação de /api/cards (o catálogo inteiro, ~7 MB de JSON): o simulador
// (cardArtService) e a página de estatísticas pedem a lista toda, e cada chamada refazia a consulta e
// montava milhares de objetos. Qualquer escrita em cartas, coleções, taxonomias ou importação limpa o cache — por isso
// este middleware fica aqui, antes de todas as rotas (uma rota que responde encerra a cadeia).
const CARDS_LIST_CACHE_MS = 30_000;
const CARDS_LIST_CACHE_MAX = 20;
const cardsListCache = new Map<string, { at: number; body: unknown }>();
// datas de lançamento por coleção para a ordem "última coleção" (muda só quando uma coleção é cadastrada)
let setReleaseCache: { at: number; dates: SetReleaseDates } | null = null;
async function setReleaseDates(): Promise<SetReleaseDates> {
  if (setReleaseCache && Date.now() - setReleaseCache.at < 10 * 60_000) return setReleaseCache.dates;
  const sets = await prisma.cardSet.findMany({ where: { isActive: true }, select: { code: true, releaseDate: true } });
  const dates: SetReleaseDates = new Map(sets.map((set) => [set.code, set.releaseDate]));
  setReleaseCache = { at: Date.now(), dates };
  return dates;
}
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && /^\/api\/(cards|sets|taxonomies|admin|import)/.test(req.path)) {
    res.once("finish", () => { if (res.statusCode < 400) { cardsListCache.clear(); setReleaseCache = null; } });
  }
  next();
});
// `?w=640` devolve a imagem redimensionada em WebP (server/imageResize.ts); sem `?w`, o original
app.use("/uploads", resizeRateLimit(), resizedUploads(uploadRootDir));
app.use("/uploads", express.static(uploadRootDir, {
  maxAge: STORAGE_DRIVER === "local" ? "1d" : 0,
  immutable: false,
}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype?.startsWith("image/")) return cb(new Error("Apenas imagens são aceitas."));
    cb(null, true);
  },
});

type CardInput = {
  code: string;
  externalId?: string | null;
  recordId?: string;
  nameEn: string;
  namePt?: string;
  metadataJson?: unknown;
  cardType: string;
  cardSubtypes?: string[];
  color?: string;
  cost?: number;
  level?: number;
  ap?: number;
  hp?: number;
  rarity?: string;
  trait?: string;
  traits?: string[];
  series?: string;
  sourceTitle?: string;
  zone?: string | null;
  linkText?: string | null;
  pilotName?: string | null;
  effectEn?: string;
  effectPt?: string;
  burstEffectPt?: string;
  burstEffectEn?: string;
  triggerKeywords?: string[];
  keywordTags?: string[];
  effectKeywords?: string[];
  textSectionsJson?: unknown;
  hasBurst?: boolean;
  hasMain?: boolean;
  hasAction?: boolean;
  oncePerTurn?: boolean;
  imageUrl?: string | null;
  thumbUrl?: string | null;
  imageSmallUrl?: string | null;
  imageMediumUrl?: string | null;
  imageLargeUrl?: string | null;
  imageSourceUrl?: string | null;
  officialUrl?: string | null;
  setId?: string | null;
  setCode?: string;
  legalityStatus?: string;
};

type SetInput = {
  code: string;
  nameEn: string;
  namePt?: string;
  officialUrl?: string | null;
  releaseDate?: string | Date | null;
  coverImage?: string | null;
  shortDescription?: string | null;
  setType?: string;
  productCodeAlt?: string | null;
  msrpUsd?: number | null;
  contentSummaryEn?: string | null;
  contentSummaryPt?: string | null;
  raritySummary?: string | null;
  productNotes?: string | null;
  sourceTitles?: string[];
  starterDeckVariantOf?: string | null;
  metadataJson?: unknown;
  seasonId?: string | null;
};

type SeasonInput = {
  code: string;
  name: string;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  notes?: string | null;
  /** rotação: coleções legais nesta Season (vazio = tudo legal) */
  legalSetCodes?: string[];
};

type RulingImportInput = {
  cardCode?: string;
  sourceType: Prisma.RulingCreateInput["sourceType"];
  title: string;
  questionEn?: string | null;
  answerEn?: string | null;
  questionPt?: string | null;
  answerPt?: string | null;
  examplePlayPt?: string | null;
  originalUrl?: string | null;
  relatedKeyword?: string | null;
  relatedPhase?: string | null;
  officialUpdatedAt?: string | Date | null;
  translationStatus?: string | null;
};

type TournamentImportInput = {
  name: string;
  organizer?: string | null;
  country?: string | null;
  city?: string | null;
  format?: string | null;
  season?: string | null;
  sourceUrl?: string | null;
  participantCount?: number | null;
  roundCount?: number | null;
  topCutSize?: number | null;
  dateStart?: string | Date | null;
  dateEnd?: string | Date | null;
};

type ImageManifestInput =
  | { entity: "card"; code: string; imageUrl?: string | null; thumbUrl?: string | null; imageSourceUrl?: string | null }
  | { entity: "set"; code: string; coverImage?: string | null; imageUrl?: string | null };

// token, sessão conferida no banco e checagens de papel (ver server/auth.ts)
const { sessions, signToken, resolveSession, authRequired, authOptional, roleRequired, hosterRequired } = createAuth({
  jwtSecret: JWT_SECRET,
  loadSessionState: (userId) =>
    prisma.user.findUnique({ where: { id: userId }, select: { isActive: true, role: true, isHoster: true, tokenVersion: true } }),
});

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40);
}

function getImageExtension(file: Express.Multer.File) {
  return IMAGE_EXTENSION_BY_TYPE[file.mimetype as SniffedImageType] ?? ".jpg";
}

function buildStorageObjectKey(file: Express.Multer.File, input?: { entity?: "cards" | "collections" | "media" | "decks" | "avatars"; cardCode?: string; artId?: string; label?: string }) {
  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const card = slugify(input?.cardCode || "uncataloged") || "uncataloged";
  const art = slugify(input?.artId || input?.label || "art") || "art";
  const suffix = crypto.randomUUID().slice(0, 8);
  const entity = input?.entity || "cards";
  return `${entity}/${yyyy}/${mm}/${card}/${art}-${suffix}${getImageExtension(file)}`;
}

function toAbsolutePublicUrl(relativeUrl: string) {
  if (relativeUrl.startsWith("http://") || relativeUrl.startsWith("https://")) return relativeUrl;
  return PUBLIC_APP_URL ? `${PUBLIC_APP_URL}${relativeUrl.startsWith("/") ? "" : "/"}${relativeUrl}` : relativeUrl;
}

async function saveImageLocally(file: Express.Multer.File, objectKey: string) {
  const absolutePath = path.join(uploadRootDir, objectKey);
  await fs.promises.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.promises.writeFile(absolutePath, file.buffer);
  const relativeUrl = `/uploads/${objectKey}`;
  return {
    imageUrl: relativeUrl,
    publicUrl: toAbsolutePublicUrl(relativeUrl),
    storageDriver: "local",
    storageBucket: "local",
    storageKey: objectKey,
  };
}

async function saveImageToSupabase(file: Express.Multer.File, objectKey: string) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Storage Supabase não configurado. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY ou use STORAGE_DRIVER=local.");
  }

  const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}/${objectKey}`;
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      "Content-Type": file.mimetype || "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "x-upsert": "true",
    },
    body: file.buffer,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Falha no upload para Supabase Storage: ${response.status} ${text}`.trim());
  }

  const publicUrl = SUPABASE_STORAGE_PUBLIC_BASE_URL
    ? `${SUPABASE_STORAGE_PUBLIC_BASE_URL}/${objectKey}`
    : `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_STORAGE_BUCKET}/${objectKey}`;

  return {
    imageUrl: publicUrl,
    publicUrl,
    storageDriver: "supabase",
    storageBucket: SUPABASE_STORAGE_BUCKET,
    storageKey: objectKey,
  };
}

async function saveUploadedCardImage(file: Express.Multer.File, input?: { entity?: "cards" | "collections" | "media" | "decks" | "avatars"; cardCode?: string; artId?: string; label?: string }) {
  if (!file.buffer?.length) throw new Error("Arquivo de imagem vazio.");
  const imageType = sniffImageType(file.buffer);
  if (!imageType) throw new Error("Formato de imagem não aceito. Use JPG, PNG, WEBP, GIF ou AVIF.");
  file.mimetype = imageType;
  const objectKey = buildStorageObjectKey(file, input);
  if (STORAGE_DRIVER === "supabase") return saveImageToSupabase(file, objectKey);
  if (STORAGE_DRIVER !== "local") throw new Error(`STORAGE_DRIVER inválido: ${STORAGE_DRIVER}. Use local ou supabase.`);
  return saveImageLocally(file, objectKey);
}

function normalizeQueryValue(input: unknown) {
  return String(input ?? "").trim();
}

// Pra filtro que aceita mais de 1 valor combinado (ex: cor Azul + Roxa, ou trait OZ +
// G Team) -- aceita separado por virgula na querystring (?color=Blue,Purple) ou
// repetido (?color=Blue&color=Purple, que o Express ja entrega como array e
// normalizeQueryValue junta com virgula via String() de array).
function normalizeMultiQueryValue(input: unknown): string[] {
  const raw = normalizeQueryValue(input);
  if (!raw) return [];
  return raw.split(",").map((v) => v.trim()).filter(Boolean);
}

function parsePositiveInt(input: unknown, fallback: number, max = 100) {
  const value = Number.parseInt(String(input ?? ""), 10);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(value, max);
}

function parseIntegerFilter(input: unknown) {
  const raw = normalizeQueryValue(input);
  if (!raw) return undefined;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : undefined;
}

function normalizeAssetUrl(input: unknown, folder: string) {
  const value = String(input ?? "").trim().replace(/\\/g, "/");
  if (!value) return null;
  if (value.startsWith("http://") || value.startsWith("https://") || value.startsWith("/")) return value;
  return `/${folder}/${value.replace(/^\/+/, "")}`;
}

function toDateOrNull(input: unknown) {
  if (!input) return null;
  const date = input instanceof Date ? input : new Date(String(input));
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseOptionalFloat(input: unknown) {
  if (input === null || input === undefined) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const normalized = raw.replace(/\$/g, "").replace(/\s+/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(/,/g, ".");
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function normalizeSetType(value: unknown): SetKind {
  const raw = String(value || "BOOSTER_PACK").trim().toUpperCase();
  if (raw === "STARTER_DECK") return SetKind.STARTER_DECK;
  if (raw === "ACCESSORIES") return SetKind.ACCESSORIES;
  if (raw === "PREMIUM_BANDAI") return SetKind.PREMIUM_BANDAI;
  if (raw === "OTHER") return SetKind.OTHER;
  return SetKind.BOOSTER_PACK;
}

function normalizeCardType(value: unknown): CardType {
  const raw = String(value || "UNIT").trim().toUpperCase().replace(/[^A-Z]+/g, "_");
  if (raw === "PILOT") return CardType.PILOT;
  if (raw === "COMMAND") return CardType.COMMAND;
  if (raw === "COMMAND_PILOT") return CardType.COMMAND_PILOT;
  if (raw === "BASE") return CardType.BASE;
  if (raw === "RESOURCE") return CardType.RESOURCE;
  if (raw === "EX_BASE") return CardType.EX_BASE;
  if (raw === "EX_RESOURCE") return CardType.EX_RESOURCE;
  if (raw === "UNIT_TOKEN") return CardType.UNIT_TOKEN;
  return CardType.UNIT;
}

function normalizeTaxonomyKind(value: unknown): TaxonomyKind {
  const raw = String(value || "TRAIT").trim().toUpperCase();
  return raw === "SOURCE_TITLE" ? TaxonomyKind.SOURCE_TITLE : TaxonomyKind.TRAIT;
}

function normalizeArtVariants(card: CardInput) {
  const incomingMetadata = card.metadataJson && typeof card.metadataJson === "object" && !Array.isArray(card.metadataJson)
    ? (card.metadataJson as Record<string, unknown>)
    : {};
  const rawVariants = Array.isArray(incomingMetadata.artVariants) ? incomingMetadata.artVariants as Array<any> : [];
  const fallbackVariant = card.imageUrl || card.thumbUrl || card.imageSourceUrl
    ? [{
        id: "art-1",
        label: "Arte 1",
        smallUrl: card.imageSmallUrl || card.thumbUrl,
        mediumUrl: card.imageMediumUrl || card.imageUrl,
        largeUrl: card.imageLargeUrl || card.imageUrl,
        url: card.imageMediumUrl || card.imageUrl,
        thumbUrl: card.imageSmallUrl || card.thumbUrl,
        sourceUrl: card.imageSourceUrl,
        rarity: card.rarity || null,
        isPrimary: true,
        position: 0,
      }]
    : [];

  const seeded = (rawVariants.length ? rawVariants : fallbackVariant)
    .map((item: any, index: number) => ({
      id: String(item?.id || `art-${index + 1}`),
      label: String(item?.label || `Arte ${index + 1}`),
      smallUrl: normalizeAssetUrl(item?.smallUrl || item?.thumbUrl, "images/cards/thumbs"),
      mediumUrl: normalizeAssetUrl(item?.mediumUrl || item?.url || item?.imageUrl, "images/cards"),
      largeUrl: normalizeAssetUrl(item?.largeUrl, "images/cards"),
      url: normalizeAssetUrl(item?.mediumUrl || item?.url || item?.imageUrl, "images/cards"),
      thumbUrl: normalizeAssetUrl(item?.smallUrl || item?.thumbUrl, "images/cards/thumbs"),
      sourceUrl: String(item?.sourceUrl || item?.imageSourceUrl || "").trim() || null,
      rarity: String(item?.rarity || card.rarity || "").trim() || null,
      isPrimary: Boolean(item?.isPrimary),
      position: Number.isFinite(Number(item?.position)) ? Number(item.position) : index,
    }))
    .filter((item) => item.url || item.thumbUrl || item.sourceUrl || item.label || item.isPrimary);

  if (!seeded.length) return { artVariants: [], primary: null as null | (typeof seeded)[number] };

  let primaryIndex = seeded.findIndex((item) => item.isPrimary);
  if (primaryIndex < 0) primaryIndex = seeded.findIndex((item) => Boolean(item.url));
  if (primaryIndex < 0) primaryIndex = 0;

  const artVariants = seeded.map((item, index) => ({ ...item, isPrimary: index === primaryIndex, position: index }));
  const primary = artVariants[primaryIndex] || null;
  return { artVariants, primary };
}

function buildEffectText(card: CardInput) {
  const sections = Array.isArray(card.textSectionsJson) ? card.textSectionsJson as Array<any> : [];
  if (!sections.length) return { effectPt: card.effectPt || null, effectEn: card.effectEn || null };
  const pt = sections.map((section) => (section?.textPt ? `[${section.label || section.kind || "effect"}] ${section.textPt}` : null)).filter(Boolean).join("\n");
  const en = sections.map((section) => (section?.textEn ? `[${section.label || section.kind || "effect"}] ${section.textEn}` : null)).filter(Boolean).join("\n");
  return { effectPt: pt || card.effectPt || null, effectEn: en || card.effectEn || null };
}

function normalizeCardEffectPayload(card: CardInput) {
  const parsed = parseCardEffects(card.effectPt || "", card.burstEffectPt || "");
  const mergedSections = Array.isArray(card.textSectionsJson) && card.textSectionsJson.length
    ? card.textSectionsJson
    : parsed.sections;

  const incomingMetadata = card.metadataJson && typeof card.metadataJson === "object" && !Array.isArray(card.metadataJson)
    ? (card.metadataJson as Record<string, unknown>)
    : {};

  const metadataJson = {
    ...incomingMetadata,
    nativeKeywordTags: parsed.nativeKeywordTags,
    conditionalKeywordTags: parsed.conditionalKeywordTags,
    keywordMeta: parsed.keywordMeta,
    sectionMeta: parsed.sectionMeta,
    linkRequirements: parsed.linkRequirements,
  };

  return {
    triggerKeywords: TRIGGER_KEYWORDS.filter((name) => parsed.triggerKeywords.includes(name) || (Array.isArray(card.triggerKeywords) && card.triggerKeywords.includes(name))),
    effectKeywords: Array.from(new Set([...(Array.isArray(card.effectKeywords) ? card.effectKeywords : []), ...parsed.effectKeywords])),
    keywordTags: EFFECT_KEYWORDS.filter((name) => parsed.keywordTags.includes(name) || (Array.isArray(card.keywordTags) && card.keywordTags.includes(name))),
    textSectionsJson: (mergedSections as Prisma.InputJsonValue) ?? Prisma.JsonNull,
    metadataJson: (metadataJson as Prisma.InputJsonValue) ?? Prisma.JsonNull,
    hasBurst: Boolean(card.hasBurst || parsed.hasBurst),
    hasMain: Boolean(card.hasMain || parsed.hasMain),
    hasAction: Boolean(card.hasAction || parsed.hasAction),
    oncePerTurn: Boolean(card.oncePerTurn || parsed.oncePerTurn),
  };
}

async function upsertSets(items: SetInput[]) {
  const setMap = new Map<string, string>();
  for (const set of items) {
    const saved = await prisma.cardSet.upsert({
      where: { code: set.code },
      update: {
        code: set.code,
        nameEn: set.nameEn,
        namePt: set.namePt || null,
        officialUrl: set.officialUrl || null,
        releaseDate: toDateOrNull(set.releaseDate),
        coverImage: normalizeAssetUrl(set.coverImage, "images/sets"),
        shortDescription: set.shortDescription || null,
        setType: normalizeSetType(set.setType),
        productCodeAlt: set.productCodeAlt || null,
        msrpUsd: parseOptionalFloat(set.msrpUsd),
        contentSummaryEn: set.contentSummaryEn || null,
        contentSummaryPt: set.contentSummaryPt || null,
        raritySummary: set.raritySummary || null,
        productNotes: set.productNotes || null,
        sourceTitles: Array.isArray(set.sourceTitles) ? set.sourceTitles.filter(Boolean) : [],
        starterDeckVariantOf: set.starterDeckVariantOf || null,
        metadataJson: (set.metadataJson as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        seasonId: set.seasonId || null,
        isActive: true,
        deletedAt: null,
      },
      create: {
        code: set.code,
        nameEn: set.nameEn,
        namePt: set.namePt || null,
        officialUrl: set.officialUrl || null,
        releaseDate: toDateOrNull(set.releaseDate),
        coverImage: normalizeAssetUrl(set.coverImage, "images/sets"),
        shortDescription: set.shortDescription || null,
        setType: normalizeSetType(set.setType),
        productCodeAlt: set.productCodeAlt || null,
        msrpUsd: parseOptionalFloat(set.msrpUsd),
        contentSummaryEn: set.contentSummaryEn || null,
        contentSummaryPt: set.contentSummaryPt || null,
        raritySummary: set.raritySummary || null,
        productNotes: set.productNotes || null,
        sourceTitles: Array.isArray(set.sourceTitles) ? set.sourceTitles.filter(Boolean) : [],
        starterDeckVariantOf: set.starterDeckVariantOf || null,
        metadataJson: (set.metadataJson as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        seasonId: set.seasonId || null,
      },
    });
    setMap.set(set.code, saved.id);
  }
  return setMap;
}

async function upsertCards(items: CardInput[], setMap = new Map<string, string>(), fallbackSetId?: string) {
  for (const card of items) {
    const setId = card.setId ?? (card.setCode ? setMap.get(card.setCode) || null : fallbackSetId || null);
    const traits = (Array.isArray(card.traits) && card.traits.length ? card.traits : [card.trait]).filter((t): t is string => Boolean(t));
    const normalizedEffects = normalizeCardEffectPayload(card);
    const { effectPt, effectEn } = buildEffectText({ ...card, textSectionsJson: normalizedEffects.textSectionsJson });
    const metadata = normalizedEffects.metadataJson && typeof normalizedEffects.metadataJson === "object" && !Array.isArray(normalizedEffects.metadataJson)
      ? { ...(normalizedEffects.metadataJson as Record<string, unknown>) }
      : {};
    const artState = normalizeArtVariants(card);
    if (artState.artVariants.length) metadata.artVariants = artState.artVariants as unknown as Prisma.InputJsonValue;
    else delete metadata.artVariants;
    const inferredLinkText = Array.isArray(metadata.linkRequirements)
      ? metadata.linkRequirements.map((item: any) => item.qualifier).filter(Boolean).join(" | ")
      : null;
    const primaryImageUrl = artState.primary?.mediumUrl || artState.primary?.url || normalizeAssetUrl(card.imageMediumUrl || card.imageUrl, "images/cards");
    const primaryThumbUrl = artState.primary?.smallUrl || artState.primary?.thumbUrl || normalizeAssetUrl(card.imageSmallUrl || card.thumbUrl, "images/cards/thumbs");
    const primaryLargeUrl = artState.primary?.largeUrl || normalizeAssetUrl(card.imageLargeUrl || card.imageUrl, "images/cards");
    const primarySourceUrl = artState.primary?.sourceUrl || card.imageSourceUrl || null;
    const finalMetadataJson = Object.keys(metadata).length ? (metadata as Prisma.InputJsonValue) : Prisma.JsonNull;
    const data = {
        code: card.code,
        externalId: card.externalId || null,
        nameEn: card.nameEn,
        namePt: card.namePt || null,
        cardType: normalizeCardType(card.cardType),
        cardSubtypes: Array.isArray(card.cardSubtypes) ? card.cardSubtypes.filter(Boolean) : [],
        color: card.color || null,
        cost: card.cost ?? null,
        level: card.level ?? null,
        ap: card.ap ?? null,
        hp: card.hp ?? null,
        rarity: card.rarity || null,
        trait: card.trait || traits.join(" | ") || null,
        traits,
        series: card.series ? canonicalSeriesName(card.series) : null,
        sourceTitle: card.sourceTitle || card.series ? canonicalSeriesName(card.sourceTitle || card.series || "") : null,
        zone: card.zone || null,
        linkText: card.linkText || inferredLinkText || null,
        pilotName: card.pilotName || null,
        effectEn,
        effectPt,
        triggerKeywords: normalizedEffects.triggerKeywords,
        keywordTags: normalizedEffects.keywordTags,
        effectKeywords: normalizedEffects.effectKeywords,
        textSectionsJson: normalizedEffects.textSectionsJson,
        hasBurst: normalizedEffects.hasBurst,
        hasMain: normalizedEffects.hasMain,
        hasAction: normalizedEffects.hasAction,
        oncePerTurn: normalizedEffects.oncePerTurn,
        imageUrl: primaryImageUrl,
        imageSourceUrl: primarySourceUrl,
        thumbUrl: primaryThumbUrl,
        imageSmallUrl: primaryThumbUrl,
        imageMediumUrl: primaryImageUrl,
        imageLargeUrl: primaryLargeUrl,
        officialUrl: card.officialUrl || null,
        metadataJson: finalMetadataJson,
        legalityStatus: card.legalityStatus || "legal",
        isActive: true,
        deletedAt: null,
        setId,
    };
    if (card.recordId) {
      await prisma.card.update({ where: { id: card.recordId }, data });
    } else if (card.externalId) {
      await prisma.card.upsert({ where: { externalId: card.externalId }, update: data, create: data });
    } else {
      const existing = await prisma.card.findFirst({ where: { code: card.code, setId } });
      if (existing) await prisma.card.update({ where: { id: existing.id }, data });
      else await prisma.card.create({ data });
    }
    await syncCardModelForCode(card.code);
  }
}

const MODEL_FIELDS_FROM_CARD = [
  "nameEn", "namePt", "cardType", "cardSubtypes", "color", "level", "cost", "ap", "hp",
  "trait", "traits", "series", "sourceTitle", "zone", "linkText", "pilotName",
  "effectEn", "effectPt", "triggerKeywords", "keywordTags", "effectKeywords",
  "textSectionsJson", "hasBurst", "hasMain", "hasAction", "oncePerTurn", "legalityStatus",
] as const;
const ALT_ART_RARITY_PATTERN = /\+|Promo|Winner|Judge|SP/i;

/** Mantém CardModel em dia depois que upsertCards mexe num code — cria o modelo se não
 *  existir ainda, escolhe a impressão "regular" (raridade sem +/++/especial, senão a mais
 *  antiga) como fonte dos campos de identidade, e reaponta cardModelId em toda impressão
 *  do code. Mesma heurística usada em prisma/migrate-card-model-data.mjs e
 *  CardDetailPage.tsx — enquanto o admin ainda edita por impressão (fase 2 completa do
 *  redesenho de cadastro fica pra depois), isso evita que uma carta cadastrada/editada
 *  pelo admin suma das páginas públicas, que agora consultam CardModel. */
/** Mesma heurística de prisma/migrate-card-model-data.mjs: nome bruto sem parênteses é o
 *  sinal mais confiável de impressão regular — variantes (alt-art, promo, evento) sempre
 *  carregam sufixo entre parênteses no nome, mesmo quando a raridade em si não muda. */
function pickRepresentativePrint(prints: any[]) {
  const semParenteses = prints.filter((p) => !p.nameEn.includes("("));
  if (semParenteses.length === 1) return semParenteses[0];
  if (semParenteses.length > 1) {
    const regulares = semParenteses.filter((p) => !ALT_ART_RARITY_PATTERN.test(p.rarity || ""));
    const candidatas = regulares.length ? regulares : semParenteses;
    return candidatas.slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  }
  const regular = prints.find((p) => !ALT_ART_RARITY_PATTERN.test(p.rarity || ""));
  if (regular) return regular;
  return [...prints].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
}

async function syncCardModelForCode(code: string) {
  const prints = await prisma.card.findMany({ where: { code, isActive: true } });
  if (!prints.length) return;
  const representative = pickRepresentativePrint(prints);
  const modelData = Object.fromEntries(MODEL_FIELDS_FROM_CARD.map((field) => [field, (representative as any)[field]]));
  const model = await prisma.cardModel.upsert({ where: { code }, update: modelData, create: { code, ...modelData } as any });
  await prisma.card.updateMany({ where: { code }, data: { cardModelId: model.id, isPrimaryPrint: false } });
  await prisma.card.update({ where: { id: representative.id }, data: { isPrimaryPrint: true } });
}

async function upsertRulings(items: RulingImportInput[]) {
  for (const ruling of items) {
    const link = (await resolveRulingCard(prisma, ruling.cardCode)) ?? NO_CARD;
    const existing = await prisma.ruling.findFirst({
      where: {
        sourceType: ruling.sourceType,
        title: ruling.title,
        originalUrl: ruling.originalUrl || null,
        // a mesma carta por qualquer impressão (ou pelo vínculo antigo, só com cardId)
        ...(link.cardModelId ? { OR: [{ cardModelId: link.cardModelId }, { card: { is: { cardModelId: link.cardModelId } } }] } : { cardId: link.cardId, cardModelId: null }),
      },
    });

    const data = {
      sourceType: ruling.sourceType,
      title: ruling.title,
      questionEn: ruling.questionEn || null,
      answerEn: ruling.answerEn || null,
      questionPt: ruling.questionPt || null,
      answerPt: ruling.answerPt || null,
      examplePlayPt: ruling.examplePlayPt || null,
      originalUrl: ruling.originalUrl || null,
      relatedKeyword: ruling.relatedKeyword || null,
      relatedPhase: ruling.relatedPhase || null,
      officialUpdatedAt: toDateOrNull(ruling.officialUpdatedAt),
      translationStatus: ruling.translationStatus || "reviewed",
      ...link,
    };

    if (existing) await prisma.ruling.update({ where: { id: existing.id }, data });
    else await prisma.ruling.create({ data });
  }
}

async function upsertTournaments(items: TournamentImportInput[]) {
  for (const tournament of items) {
    const existing = await prisma.tournament.findFirst({
      where: {
        name: tournament.name,
        dateStart: toDateOrNull(tournament.dateStart),
      },
    });

    const data = {
      name: tournament.name,
      organizer: tournament.organizer || null,
      country: tournament.country || null,
      city: tournament.city || null,
      format: tournament.format || "constructed",
      season: tournament.season || null,
      sourceUrl: tournament.sourceUrl || null,
      participantCount: tournament.participantCount ?? null,
      roundCount: tournament.roundCount ?? null,
      topCutSize: tournament.topCutSize ?? null,
      dateStart: toDateOrNull(tournament.dateStart),
      dateEnd: toDateOrNull(tournament.dateEnd),
    };

    if (existing) await prisma.tournament.update({ where: { id: existing.id }, data });
    else await prisma.tournament.create({ data });
  }
}

async function applyImageManifest(items: ImageManifestInput[]) {
  for (const item of items) {
    if (item.entity === "card") {
      // `code` não é único em Card (mesma carta em várias coleções) — atualiza todas as impressões.
      await prisma.card.updateMany({
        where: { code: item.code },
        data: {
          imageUrl: normalizeAssetUrl(item.imageUrl, "images/cards"),
          thumbUrl: normalizeAssetUrl(item.thumbUrl, "images/cards/thumbs"),
          imageSourceUrl: item.imageSourceUrl || null,
        },
      });
      continue;
    }

    await prisma.cardSet.update({
      where: { code: item.code },
      data: {
        coverImage: normalizeAssetUrl(item.coverImage || item.imageUrl, "images/sets"),
      },
    });
  }
}

function getPagination(query: Request["query"], defaults: { pageSize?: number; maxPageSize?: number } = {}) {
  const page = parsePositiveInt(query.page, 1, 10_000);
  const pageSize = parsePositiveInt(query.pageSize, defaults.pageSize ?? 24, defaults.maxPageSize ?? 100);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize, enabled: Boolean(query.page || query.pageSize) };
}

function setPublicCache(res: Response, maxAgeSeconds = 30, staleSeconds = 120) {
  res.setHeader("Cache-Control", `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${staleSeconds}`);
}

function setPrivateCache(res: Response, maxAgeSeconds = 10, staleSeconds = 30) {
  res.setHeader("Cache-Control", `private, max-age=${maxAgeSeconds}, stale-while-revalidate=${staleSeconds}`);
}

function serializeUser(user: any, stats?: { deckCount: number; publicDeckCount: number; binderCount?: number }) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    username: user.username,
    role: user.role,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    isActive: user.isActive,
    isHoster: user.isHoster,
    isSupporter: Boolean(user.isSupporter),
    supporterSince: user.supporterSince ? (user.supporterSince instanceof Date ? user.supporterSince.toISOString() : user.supporterSince) : null,
    supporterMessage: user.supporterMessage ?? null,
    supporterTier: user.isSupporter ? (user.supporterTier ?? null) : null,
    supporterClaimPending: !user.isSupporter && Boolean(user.supporterClaimedAt),
    preferredCardLanguage: user.preferredCardLanguage,
    preferredSiteLanguage: user.preferredSiteLanguage === "en" ? "en" : "pt-BR",
    preferredTheme: user.preferredTheme,
    hasPassword: Boolean(user.passwordHash),
    emailVerified: Boolean(user.emailVerifiedAt),
    discordUsername: user.discordId ? (user.discordUsername ?? null) : null,
    discordConnected: Boolean(user.discordId),
    stats,
  };
}

async function requireActiveUser(req: RequestWithUser, res: Response) {
  const user = await prisma.user.findUnique({ where: { id: req.user!.userId } });
  if (!user || !user.isActive) {
    res.status(403).json({ error: "Usuário sem acesso ativo." });
    return null;
  }
  return user;
}

async function ensureAdminSeed() {
  // Bootstrap de conveniência: só cria a conta admin padrão se o banco ainda não tiver
  // NENHUM admin (instalação nova). Uma vez que existe um admin real, esta função não
  // mexe mais em nada — nem cria, nem atualiza senha de ninguém. Isso evita duas falhas
  // que já aconteceram em produção: (1) colisão de unique constraint em `username` contra
  // uma conta admin real já existente (derrubava a API inteira, já que o `app.listen()`
  // só roda depois desta função resolver), e (2) reset silencioso da senha do admin real
  // pra "admin123" (ou o valor de SEED_ADMIN_PASSWORD) a cada reinício do processo.
  const existingAdminCount = await prisma.user.count({ where: { role: UserRole.ADMIN } });
  if (existingAdminCount > 0) return;

  const email = process.env.SEED_ADMIN_EMAIL ?? "admin@gundambr.local";
  if (IS_PRODUCTION && !process.env.SEED_ADMIN_PASSWORD) {
    console.error("[seed] nenhum admin no banco e SEED_ADMIN_PASSWORD ausente: conta admin não criada.");
    return;
  }
  const password = process.env.SEED_ADMIN_PASSWORD ?? "admin123";
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.create({
    data: {
      email,
      username: "admin-portal",
      displayName: "Administrador Portal BR",
      passwordHash,
      role: UserRole.ADMIN,
      bio: "Conta seed administrativa do portal.",
      isActive: true,
      preferredCardLanguage: CardLanguage.PT_BR,
      preferredTheme: "dark",
    },
  });
}

/** Proxy de imagem — só existe pra dar suporte a exportações client-side que usam
 *  canvas (ex: imagem PNG da decklist), já que canvas.toBlob() exige que a imagem
 *  seja "same-origin" ou tenha CORS liberado, e o CDN de onde vêm as imagens de carta
 *  (tcgplayer-cdn.tcgplayer.com) não libera isso pra uso via canvas em outro domínio.
 *  Lista de permissão restrita de propósito — não é um proxy aberto pra qualquer URL. */
const IMAGE_PROXY_ALLOWED_HOSTS = ["tcgplayer-cdn.tcgplayer.com"];
if (process.env.SUPABASE_URL) {
  try { IMAGE_PROXY_ALLOWED_HOSTS.push(new URL(process.env.SUPABASE_URL).host); } catch { /* URL inválida no .env, ignora */ }
}

app.get("/api/image-proxy", async (req, res) => {
  const rawUrl = String(req.query.url || "");
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).json({ error: "URL inválida." });
  }
  const allowedHost = IMAGE_PROXY_ALLOWED_HOSTS.find((host) => host === parsed.host);
  if (parsed.protocol !== "https:" || !allowedHost || parsed.username || parsed.password) {
    return res.status(403).json({ error: "Domínio não permitido no proxy de imagem." });
  }
  // endereço remontado a partir do host da lista (não do texto recebido): só o caminho vem do pedido
  const target = `https://${allowedHost}${parsed.pathname}${parsed.search}`;
  try {
    const upstream = await fetch(target, { redirect: "error" });
    if (!upstream.ok || !upstream.body) return res.status(upstream.status).json({ error: "Não consegui buscar a imagem de origem." });
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "image/jpeg");
    setPublicCache(res, 3600, 86400); // imagem de carta é estável, cacheia agressivo
    const reader = upstream.body.getReader();
    const pump = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) { res.end(); return; }
      res.write(value);
      return pump();
    };
    await pump();
  } catch {
    res.status(502).json({ error: "Erro ao buscar a imagem de origem." });
  }
});

app.get("/api/health", async (_req, res) => {
  setPublicCache(res, 15, 60);
  try {
    const [userCount, cardCount, deckCount, binderCount, setCount] = await Promise.all([
      prisma.user.count({ where: { isActive: true } }),
      prisma.card.count(),
      prisma.deck.count(),
      prisma.cardBinder.count(),
      prisma.cardSet.count({ where: { isActive: true } }),
    ]);
    res.json({ ok: true, runtime: "prisma", userCount, cardCount, deckCount, binderCount, setCount, productCount: setCount });
  } catch (error) {
    console.error("[/api/health] Erro ao obter contadores:", error);
    res.status(500).json({ error: "Erro ao obter contadores do sistema." });
  }
});

const AVAILABILITY_RATE_LIMIT = 30;
const availabilityRateLimiter = createBugReportRateLimiter(AVAILABILITY_RATE_LIMIT, 15 * 60 * 1000);

app.get("/api/auth/check-availability", async (req, res) => {
  const limiterKey = authRateLimitKey(req);
  if (availabilityRateLimiter.isLimited(limiterKey)) return res.status(429).json({ error: "Muitas consultas. Aguarde alguns minutos." });
  availabilityRateLimiter.record(limiterKey);
  const email = typeof req.query.email === "string" ? req.query.email.trim().toLowerCase() : undefined;
  const username = typeof req.query.username === "string" ? req.query.username.trim().toLowerCase().replace(/^@/, "") : undefined;

  let emailAvailable: boolean | undefined;
  let usernameAvailable: boolean | undefined;

  if (email) {
    const user = await prisma.user.findUnique({ where: { email } });
    emailAvailable = !user;
  }
  if (username) {
    const user = await prisma.user.findUnique({ where: { username } });
    usernameAvailable = !user;
  }

  res.json({ emailAvailable, usernameAvailable });
});

app.post("/api/auth/register", async (req, res) => {
  const { email, password, displayName, username: customUsername, recaptchaToken } = req.body as {
    email?: string;
    password?: string;
    displayName?: string;
    username?: string;
    recaptchaToken?: string;
  };
  const recaptchaCheck = await recaptchaVerifier.verify(recaptchaToken, "REGISTER");
  if (!recaptchaCheck.valid) {
    return res.status(400).json({ error: "Falha na verificação de segurança (reCAPTCHA). Tente novamente." });
  }

  // 1. Campos obrigatórios
  if (!email || !password || !displayName) {
    return res.status(400).json({ error: "Nome completo, email e senha são obrigatórios." });
  }

  // 2. Nome completo
  const cleanDisplayName = displayName.trim();
  if (cleanDisplayName.length < 3) {
    return res.status(400).json({ error: "Informe seu nome completo (mínimo de 3 caracteres)." });
  }

  // 3. Formato de e-mail
  const normalizedEmail = email.trim().toLowerCase();
  const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
  if (normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
    return res.status(400).json({ error: "Informe um endereço de e-mail válido." });
  }

  // 4. Verificação de e-mail duplicado
  if (await prisma.user.findUnique({ where: { email: normalizedEmail } })) {
    return res.status(409).json({ error: "Já existe uma conta com este e-mail. Entre ou use \"Esqueci minha senha\"." });
  }

  // 5. Validação de senha forte
  const passCheck = validatePasswordRequirements(password);
  if (!passCheck.valid) {
    return res.status(400).json({ error: passCheck.error });
  }

  // 6. Nome de usuário
  let username: string;
  if (customUsername && customUsername.trim()) {
    const cleanUsername = customUsername.trim().toLowerCase().replace(/^@/, "");
    if (!/^[a-z0-9_-]{3,30}$/.test(cleanUsername)) {
      return res.status(400).json({ error: "O nome de usuário deve ter entre 3 e 30 caracteres e conter apenas letras, números, hífens ou sublinhados." });
    }
    const existingUser = await prisma.user.findUnique({ where: { username: cleanUsername } });
    if (existingUser) {
      return res.status(409).json({ error: "Este nome de usuário já está em uso. Escolha outro." });
    }
    username = cleanUsername;
  } else {
    const usernameBase = slugify(cleanDisplayName || normalizedEmail.split("@")[0] || "user");
    username = usernameBase;
    let suffix = 1;
    while (await prisma.user.findUnique({ where: { username } })) {
      username = `${usernameBase}-${suffix++}`;
    }
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      displayName: cleanDisplayName,
      username,
      passwordHash,
      role: UserRole.USER,
      isActive: true,
      preferredCardLanguage: CardLanguage.PT_BR,
      preferredTheme: "dark",
    },
  });
  // o link de confirmação vai em segundo plano: o cadastro não espera o SMTP
  void sendVerificationEmail(authEmailDeps, user, req).catch((err) => console.error("[email] confirmação no cadastro:", err));
  const token = signToken({ userId: user.id, role: user.role, email: user.email, username: user.username, isHoster: user.isHoster, tv: user.tokenVersion });
  res.status(201).json({ token, user: serializeUser(user) });
});

// Rate-limit de tentativas de login/Google (mitiga brute-force e credential stuffing
// contra /api/auth/login e /api/auth/google). Reaproveita o mesmo limiter in-memory já
// usado no bug report do simulador (docs/44), só com limite/janela diferentes: 8
// tentativas / 15min. Chave = IP + identificador (email do corpo, quando disponível) —
// assim um único IP não esgota a cota de várias contas de uma vez, mas cada IP+conta
// ainda tem um teto próprio. `record()` roda em toda tentativa (sucesso ou falha), não
// só nas bem-sucedidas, já que o objetivo é limitar o número de tentativas em si.
const AUTH_RATE_LIMIT = 8;
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const authRateLimiter = createBugReportRateLimiter(AUTH_RATE_LIMIT, AUTH_RATE_WINDOW_MS);

// Teto por conta, independente do IP: mesmo que o IP do visitante seja falsificável (X-Forwarded-For mal
// configurado no proxy), tentativas contra UM e-mail continuam limitadas.
const AUTH_IDENTIFIER_RATE_LIMIT = 20;
const authIdentifierRateLimiter = createBugReportRateLimiter(AUTH_IDENTIFIER_RATE_LIMIT, AUTH_RATE_WINDOW_MS);
function authIdentifierLimited(identifier?: string): boolean {
  if (!identifier) return false;
  const key = `id:${identifier}`;
  if (authIdentifierRateLimiter.isLimited(key)) return true;
  authIdentifierRateLimiter.record(key);
  return false;
}

function authRateLimitKey(req: Request, identifier?: string): string {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  return identifier ? `${ip}:${identifier}` : ip;
}

// Ambiente remoto (VPS/produção), mesmo sem NODE_ENV explícito — mesma detecção de antes.
const isRemoteEnv = Boolean(
  process.env.NODE_ENV === "production" ||
    process.env.SMTP_HOST?.includes("hostinger") ||
    (process.env.MAIL_FROM && /@anaheimhub\.com$/i.test(process.env.MAIL_FROM.trim())) ||
    process.env.PM2_HOME ||
    process.env.PWD?.includes("/root/") ||
    process.env.HOME?.includes("/root") ||
    (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("localhost") && !process.env.DATABASE_URL.includes("127.0.0.1")),
);

// Link dos e-mails: o cabeçalho Host/X-Forwarded-Host só vale se a origem estiver em ALLOWED_ORIGINS
// (ver server/publicAppUrl.ts — antes um cabeçalho forjado mandava o token de reset para outro site).
const resolvePublicAppUrl = (req?: Request): string =>
  resolvePublicAppUrlFrom(req, { allowedOrigins, envUrl: process.env.PUBLIC_APP_URL, isRemote: isRemoteEnv });

// Recuperação de senha e confirmação de e-mail (SMTP da Hostinger, remetente nao-responda@anaheimhub.com).
const authEmailDeps = {
  prisma,
  mailer: createMailer(),
  publicUrl: resolvePublicAppUrl,
  rateLimited: (req: Request, identifier?: string) => {
    const key = authRateLimitKey(req, identifier);
    if (authIdentifierLimited(identifier)) return true;
    if (authRateLimiter.isLimited(key)) return true;
    authRateLimiter.record(key);
    return false;
  },
  authRequired: authRequired as RequestHandler,
};
registerAuthEmailRoutes(app, authEmailDeps);

app.post("/api/auth/login", async (req, res) => {
  const { email, password, recaptchaToken } = req.body as { email?: string; password?: string; recaptchaToken?: string };
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedPassword = String(password || "");
  const rateLimitKey = authRateLimitKey(req, normalizedEmail || undefined);
  if (authIdentifierLimited(normalizedEmail || undefined) || authRateLimiter.isLimited(rateLimitKey)) {
    return res.status(429).json({ error: "Muitas tentativas de login. Aguarde alguns minutos antes de tentar de novo." });
  }
  authRateLimiter.record(rateLimitKey);
  const recaptchaCheck = await recaptchaVerifier.verify(recaptchaToken, "LOGIN");
  if (!recaptchaCheck.valid) {
    return res.status(400).json({ error: "Falha na verificação de segurança (reCAPTCHA). Tente novamente." });
  }
  if (!normalizedEmail || !normalizedPassword) return res.status(400).json({ error: "Email e senha são obrigatórios." });
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user || !user.isActive) return res.status(401).json({ error: "Credenciais inválidas ou usuário inativo." });
  if (!user.passwordHash) return res.status(401).json({ error: "Essa conta usa login com Google — entre pelo botão \"Continuar com Google\"." });
  if (!(await bcrypt.compare(normalizedPassword, user.passwordHash))) return res.status(401).json({ error: "Credenciais inválidas ou usuário inativo." });
  const token = signToken({ userId: user.id, role: user.role, email: user.email, username: user.username, isHoster: user.isHoster, tv: user.tokenVersion });
  res.json({ token, user: serializeUser(user) });
});

/** Login/cadastro com Google — verifica o ID token emitido pelo Google Identity
 *  Services no front-end (não confia em nada que o cliente mande além do token
 *  assinado). Se já existe conta com esse e-mail (cadastrada por senha), vincula o
 *  googleId a ela em vez de criar duplicata — assim o jogador pode entrar pelos dois
 *  caminhos na mesma conta depois. Login com senha continua existindo exatamente
 *  igual, isso aqui é só um caminho adicional. */
app.post("/api/auth/google", async (req, res) => {
  const { credential } = req.body as { credential?: string };
  // E-mail só é conhecido depois de verificar o token do Google — chave por IP aqui
  // (o login por senha acima já soma o identificador de email quando disponível).
  const rateLimitKey = authRateLimitKey(req);
  if (authRateLimiter.isLimited(rateLimitKey)) {
    return res.status(429).json({ error: "Muitas tentativas de login. Aguarde alguns minutos antes de tentar de novo." });
  }
  authRateLimiter.record(rateLimitKey);
  if (!credential) return res.status(400).json({ error: "Token do Google ausente." });
  if (!process.env.GOOGLE_CLIENT_ID) return res.status(503).json({ error: "Login com Google não configurado neste ambiente." });

  let payload: { sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string } | undefined;
  try {
    const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
    payload = ticket.getPayload() as typeof payload;
  } catch {
    return res.status(401).json({ error: "Token do Google inválido ou expirado." });
  }
  if (!payload || !payload.email || !payload.email_verified) return res.status(401).json({ error: "Não foi possível confirmar o e-mail do Google." });

  const normalizedEmail = payload.email.trim().toLowerCase();
  let user = await prisma.user.findUnique({ where: { googleId: payload.sub } });
  let created = false;

  if (!user) {
    const existingByEmail = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingByEmail) {
      // Já tinha conta por senha com esse e-mail — vincula o Google a ela em vez de duplicar.
      user = await prisma.user.update({
        where: { id: existingByEmail.id },
        data: { googleId: payload.sub, avatarUrl: existingByEmail.avatarUrl || payload.picture || null, emailVerifiedAt: existingByEmail.emailVerifiedAt ?? new Date() },
      });
    } else {
      const displayName = payload.name || normalizedEmail.split("@")[0];
      const usernameBase = slugify(displayName);
      let username = usernameBase;
      let suffix = 1;
      while (await prisma.user.findUnique({ where: { username } })) username = `${usernameBase}-${suffix++}`;
      created = true;
      user = await prisma.user.create({
        data: {
          email: normalizedEmail,
          displayName,
          username,
          googleId: payload.sub,
          avatarUrl: payload.picture || null,
          emailVerifiedAt: new Date(), // o Google já confirmou o e-mail (email_verified)
          role: UserRole.USER,
          isActive: true,
          preferredCardLanguage: CardLanguage.PT_BR,
          preferredTheme: "dark",
        },
      });
    }
  }

  if (!user.isActive) return res.status(401).json({ error: "Usuário inativo." });
  const token = signToken({ userId: user.id, role: user.role, email: user.email, username: user.username, isHoster: user.isHoster, tv: user.tokenVersion });
  res.json({ token, user: serializeUser(user), created });
});

app.get("/api/auth/me", authRequired, async (req: RequestWithUser, res) => {
  const user = await requireActiveUser(req, res);
  if (!user) return;
  const [deckCount, publicDeckCount, binderCount] = await Promise.all([
    prisma.deck.count({ where: { userId: user.id } }),
    prisma.deck.count({ where: { userId: user.id, visibility: "PUBLIC" } }),
    prisma.cardBinder.count({ where: { userId: user.id } }),
  ]);
  res.json(serializeUser(user, { deckCount, publicDeckCount, binderCount }));
});

app.put("/api/auth/me", authRequired, async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  const { displayName, username, bio, avatarUrl, preferredCardLanguage, preferredSiteLanguage, preferredTheme } = req.body as { displayName?: string; username?: string; bio?: string; avatarUrl?: string; preferredCardLanguage?: string; preferredSiteLanguage?: string; preferredTheme?: string };
  const cleanDisplayName = displayName === undefined ? undefined : displayName.trim();
  if (cleanDisplayName !== undefined && (cleanDisplayName.length < 3 || cleanDisplayName.length > 60)) {
    return res.status(400).json({ error: "O nome de exibição deve ter entre 3 e 60 caracteres." });
  }
  // @usuário: quem entrou pelo Google recebeu um gerado do nome da conta Google e não tinha como trocar
  const cleanUsername = username === undefined ? undefined : username.trim().toLowerCase().replace(/^@/, "");
  const usernameChanged = cleanUsername !== undefined && cleanUsername !== current.username;
  if (usernameChanged) {
    if (!/^[a-z0-9_-]{3,30}$/.test(cleanUsername)) {
      return res.status(400).json({ error: "O nome de usuário deve ter entre 3 e 30 caracteres e conter apenas letras, números, hífens ou sublinhados." });
    }
    if (await prisma.user.findUnique({ where: { username: cleanUsername } })) {
      return res.status(409).json({ error: "Esse nome de usuário já está em uso." });
    }
  }
  if (preferredCardLanguage !== undefined && preferredCardLanguage !== CardLanguage.PT_BR && preferredCardLanguage !== CardLanguage.EN) {
    return res.status(400).json({ error: "Idioma das cartas inválido." });
  }
  if (preferredSiteLanguage !== undefined && preferredSiteLanguage !== "pt-BR" && preferredSiteLanguage !== "en") {
    return res.status(400).json({ error: "Idioma do site inválido." });
  }
  const user = await prisma.user.update({
    where: { id: req.user!.userId },
    data: {
      displayName: cleanDisplayName ?? current.displayName,
      ...(usernameChanged ? { username: cleanUsername } : {}),
      bio: bio ?? current.bio,
      avatarUrl: avatarUrl ?? current.avatarUrl,
      preferredCardLanguage: (preferredCardLanguage as CardLanguage | undefined) ?? current.preferredCardLanguage,
      preferredSiteLanguage: preferredSiteLanguage ?? current.preferredSiteLanguage,
      preferredTheme: preferredTheme ?? current.preferredTheme,
    },
  });
  // o token carrega o @usuário (nome na fila do simulador): troca junto para não ficar o antigo até o próximo login
  if (usernameChanged) {
    const token = signToken({ userId: user.id, role: user.role, email: user.email, username: user.username, isHoster: user.isHoster, tv: user.tokenVersion });
    return res.json({ ...serializeUser(user), token });
  }
  res.json(serializeUser(user));
});

app.put("/api/auth/password", authRequired, async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
  const passCheck = validatePasswordRequirements(newPassword || "");
  if (!passCheck.valid || !newPassword) return res.status(400).json({ error: passCheck.error || "Informe a nova senha." });
  if (current.passwordHash) {
    // Conta com senha de verdade -- exige confirmar a atual antes de trocar.
    if (!currentPassword) return res.status(400).json({ error: "Informe a senha atual." });
    if (!(await bcrypt.compare(currentPassword, current.passwordHash))) return res.status(401).json({ error: "Senha atual inválida." });
  }
  // Conta so-com-Google (passwordHash nulo) -- nao tem senha atual pra conferir, deixa
  // definir uma agora (isso NAO desativa o login por Google, so adiciona um segundo
  // caminho de acesso pra essa conta).
  const passwordHash = await bcrypt.hash(newPassword, 10);
  // nova versão: tokens emitidos antes (outros aparelhos, token vazado) deixam de valer; este aparelho recebe um novo
  const updated = await prisma.user.update({ where: { id: current.id }, data: { passwordHash, tokenVersion: { increment: 1 } } });
  sessions.invalidate(current.id);
  const token = signToken({ userId: updated.id, role: updated.role, email: updated.email, username: updated.username, isHoster: updated.isHoster, tv: updated.tokenVersion });
  res.json({ ok: true, token });
});

// Upload de avatar -- aberto a qualquer usuario autenticado (diferente do upload
// generico de imagem de carta, que exige ADMIN/EDITOR). Ja atualiza avatarUrl direto
// no registro do usuario, nao precisa de um PUT separado depois.
app.post("/api/auth/me/avatar", authRequired, upload.single("image"), async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  try {
    if (!req.file) return res.status(400).json({ error: "Arquivo não enviado." });
    const saved = await saveUploadedCardImage(req.file, { entity: "avatars", label: current.id });
    const user = await prisma.user.update({ where: { id: current.id }, data: { avatarUrl: saved.publicUrl } });
    res.status(201).json(serializeUser(user));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Erro ao enviar avatar." });
  }
});

app.get("/api/users/admin", authRequired, roleRequired([UserRole.ADMIN]), async (_req, res) => {
  setPrivateCache(res, 5, 20);
  const users = await prisma.user.findMany({ orderBy: [{ createdAt: "desc" }], include: { _count: { select: { decks: true, binders: true } } } });
  res.json(users);
});

app.put("/api/users/admin/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  const payload = req.body as { displayName?: string; role?: UserRole; isActive?: boolean; bio?: string; isHoster?: boolean; isSupporter?: boolean };
  const user = await prisma.user.update({
    where: { id },
    data: {
      displayName: payload.displayName,
      role: payload.role,
      isActive: payload.isActive,
      bio: payload.bio,
      isHoster: payload.isHoster,
      isSupporter: payload.isSupporter,
      supporterSince: payload.isSupporter ? new Date() : (payload.isSupporter === false ? null : undefined),
      // mesmas regras da aba Apoiadores (server/routes/supporterRoutes.ts): conceder resolve o pedido; revogar limpa a patente
      ...(payload.isSupporter === true ? { supporterClaimedAt: null } : {}),
      ...(payload.isSupporter === false ? { supporterClaimedAt: null, supporterTier: null } : {}),
    },
  });
  // papel, organizador ou desativação valem na próxima requisição da pessoa, sem esperar o cache
  sessions.invalidate(id);
  res.json(serializeUser(user));
});

// Fase B: busca mínima de usuários pra o Hoster adicionar participantes num evento --
// antes só existia o perfil público por username exato (/api/users/:username), sem
// forma de listar/procurar contas. Restrito a Hoster/ADMIN (mesmo público que já
// enxerga userId em formulários de vínculo), retorna só os campos essenciais.
app.get("/api/users/search", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json([]);
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      OR: [
        { username: { contains: q, mode: "insensitive" } },
        { displayName: { contains: q, mode: "insensitive" } },
      ],
    },
    select: { id: true, username: true, displayName: true, avatarUrl: true },
    orderBy: [{ username: "asc" }],
    take: 10,
  });
  res.json(users);
});

// Apoio comunitário (mural, pedido "já apoiei", patentes e tags): server/routes/supporterRoutes.ts
registerSupporterRoutes(app, {
  prisma,
  authRequired,
  roleRequired,
  invalidateSession: (userId) => sessions.invalidate(userId),
  currentUserId: (req) => (req as RequestWithUser).user?.userId,
});

// Lixeira de cartas do admin (restaurar carta/impressão ocultada): server/routes/cardTrashRoutes.ts
registerCardTrashRoutes(app, { prisma, authRequired, roleRequired, pickRepresentativePrint });

// Contadores de filas do admin (badge no botão "Admin"): server/routes/adminInboxRoutes.ts
registerAdminInboxRoutes(app, { prisma, authRequired, roleRequired });
// Mesa do instrutor (dicas de jogadas nos posts de análise): server/routes/instructorDeskRoutes.ts
registerInstructorDeskRoutes(app, { prisma, authRequired, roleRequired });
// Relatório de Piloto (formulário da comunidade nas páginas de carta e deck): server/routes/pilotReportRoutes.ts
registerPilotReportRoutes(app, {
  prisma,
  authOptional,
  authRequired,
  roleRequired,
  verifyRecaptcha: (token, action) => recaptchaVerifier.verify(token, action),
  archetypeExists: async (slug) => archetypeRows(await getVedaIndex(prisma), {}).some((r) => r.archetype.slug === slug),
  currentUser: (req) => {
    const user = (req as RequestWithUser).user;
    return user ? { userId: user.userId, username: user.username } : null;
  },
});
// LGPD: pedido para ocultar o nome nos resultados de torneio (fila no admin): server/routes/playerPrivacyRoutes.ts
registerPlayerPrivacyRoutes(app, {
  prisma,
  authRequired,
  roleRequired,
  verifyRecaptcha: (token, action) => recaptchaVerifier.verify(token, action),
  playerExists: async (slug) => {
    const found = vedaPlayer(await getVedaIndex(prisma), slug);
    return found ? { name: found.player.name } : null;
  },
  invalidatePlayerData: invalidateVedaIndex,
  currentUserId: (req) => (req as RequestWithUser).user?.userId,
});

// Assistente de regras pt-BR (busca + resposta com fontes, cota diária): server/routes/rulesAssistantRoutes.ts
registerRulesAssistantRoutes(app, {
  prisma,
  authRequired,
  currentUser: (req) => (req as RequestWithUser).user as { userId: string; guest?: boolean } | undefined,
});

// Conectar o Discord na conta (cargo da patente e das tags no servidor): server/routes/discordLinkRoutes.ts
registerDiscordLinkRoutes(app, {
  prisma,
  authRequired,
  jwtSecret: JWT_SECRET,
  invalidateSession: (userId) => sessions.invalidate(userId),
  currentUserId: (req) => (req as RequestWithUser).user?.userId,
});

app.get("/api/users/:username", async (req, res) => {
  setPublicCache(res, 20, 60);
  const username = String(req.params.username);
  const user = await prisma.user.findUnique({ where: { username }, include: { tags: { select: { tag: true } } } });
  if (!user || !user.isActive) return res.status(404).json({ error: "Perfil não encontrado." });
  const [decks, binders] = await Promise.all([
    prisma.deck.findMany({
      where: { userId: user.id, visibility: "PUBLIC" },
      include: { items: { include: { card: true } } },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.cardBinder.findMany({
      where: { userId: user.id, isPublic: true },
      include: { _count: { select: { items: true } } },
      orderBy: [{ createdAt: "asc" }],
    }),
  ]);
  res.json({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    isSupporter: Boolean(user.isSupporter),
    supporterSince: user.supporterSince ? user.supporterSince.toISOString() : null,
    supporterTier: user.isSupporter ? user.supporterTier : null,
    tags: normalizeUserTags(user.tags.map((t) => t.tag)),
    decks,
    binders,
  });
});

app.get("/api/binders/me", authRequired, async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  const binders = await prisma.cardBinder.findMany({
    where: { userId: current.id },
    include: { items: { include: { card: { include: { set: true } } }, orderBy: { position: "asc" } }, _count: { select: { items: true } } },
    orderBy: [{ createdAt: "asc" }],
  });
  res.json(binders);
});

app.get("/api/binders/me/:id", authRequired, async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  const binder = await prisma.cardBinder.findFirst({
    where: { id: String(req.params.id), userId: current.id },
    include: { items: { include: { card: { include: { set: true } } }, orderBy: { position: "asc" } } },
  });
  if (!binder) return res.status(404).json({ error: "Binder não encontrado." });
  res.json(binder);
});

app.post("/api/binders/me", authRequired, async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  const payload = req.body as { name?: string; description?: string; isPublic?: boolean };
  const binder = await prisma.cardBinder.create({
    data: {
      userId: current.id,
      name: payload.name?.trim() || "Novo binder",
      description: payload.description,
      isPublic: payload.isPublic ?? true,
    },
    include: { items: true },
  });
  res.status(201).json(binder);
});

app.put("/api/binders/me/:id", authRequired, async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  const binderId = String(req.params.id);
  const existing = await prisma.cardBinder.findFirst({ where: { id: binderId, userId: current.id } });
  if (!existing) return res.status(404).json({ error: "Binder não encontrado." });

  const payload = req.body as { name?: string; description?: string; isPublic?: boolean; items?: Array<{ cardId: string; quantity: number; note?: string | null; position?: number; tag?: BinderItemTag | null }> };
  await prisma.cardBinder.update({
    where: { id: binderId },
    data: { name: payload.name, description: payload.description, isPublic: payload.isPublic },
  });
  if (payload.items) {
    await prisma.cardBinderItem.deleteMany({ where: { binderId } });
    if (payload.items.length) {
      await prisma.cardBinderItem.createMany({
        data: payload.items.map((item, index) => ({ binderId, cardId: item.cardId, quantity: item.quantity, note: item.note || null, position: item.position ?? index, tag: item.tag || null })),
      });
    }
  }
  const full = await prisma.cardBinder.findUnique({ where: { id: binderId }, include: { items: { include: { card: { include: { set: true } } }, orderBy: { position: "asc" } } } });
  res.json(full);
});

app.delete("/api/binders/me/:id", authRequired, async (req: RequestWithUser, res) => {
  const current = await requireActiveUser(req, res);
  if (!current) return;
  const binderId = String(req.params.id);
  const existing = await prisma.cardBinder.findFirst({ where: { id: binderId, userId: current.id } });
  if (!existing) return res.status(404).json({ error: "Binder não encontrado." });
  await prisma.cardBinder.delete({ where: { id: binderId } });
  res.status(204).send();
});

app.get("/api/binders/share/:shareId", authOptional, async (req: RequestWithUser, res) => {
  const binder = await prisma.cardBinder.findUnique({
    where: { shareId: String(req.params.shareId) },
    include: { user: { select: PUBLIC_USER_SELECT }, items: { include: { card: { include: { set: true } } }, orderBy: { position: "asc" } } },
  });
  const isOwner = Boolean(req.user && binder && req.user.userId === binder.userId);
  if (!binder || !binder.user.isActive || (!binder.isPublic && !isOwner)) return res.status(404).json({ error: "Pasta não encontrada." });
  if (!isOwner) setPublicCache(res, 20, 60); // dono pode ver versão privada sempre fresca, sem cache
  res.json(binder);
});

// Pública por padrão -- só ADMIN/EDITOR autenticado consegue listar rascunho/revisão (pra
// alimentar o CMS). Sem isso, omitir `status` na query devolvia TODOS os posts (inclusive
// DRAFT) pra qualquer visitante -- artigo não publicado vazando pelo endpoint público.
app.get("/api/posts", authOptional, async (req: RequestWithUser, res) => {
  setPublicCache(res, 20, 90);
  const status = normalizeQueryValue(req.query.status);
  const pagination = getPagination(req.query, { pageSize: 12, maxPageSize: 50 });
  const isEditor = req.user?.role === UserRole.ADMIN || req.user?.role === UserRole.EDITOR;
  const q = normalizeQueryValue(req.query.q)?.trim();
  const type = normalizeQueryValue(req.query.type);
  const tag = normalizePostTags([normalizeQueryValue(req.query.tag) ?? ""])[0];
  const sort = normalizeQueryValue(req.query.sort);
  const statusWhere: Prisma.PostWhereInput = isEditor ? (status ? { status: status as PostStatus } : {}) : { status: PostStatus.PUBLISHED };
  const where: Prisma.PostWhereInput = {
    ...statusWhere,
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { excerpt: { contains: q, mode: "insensitive" } }] } : {}),
    ...(type && (Object.values(PostType) as string[]).includes(type) ? { postType: type as PostType } : {}),
    ...(tag ? { tags: { has: tag } } : {}),
  };
  // vitrine pública (home e /articles): o mais novo primeiro pela data de publicação, não pela última edição
  const newest: Prisma.PostOrderByWithRelationInput[] = [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }];
  const orderBy: Prisma.PostOrderByWithRelationInput[] =
    sort === "oldest" ? [{ publishedAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }]
    : sort === "popular" ? [{ likeCount: "desc" }, ...newest]
    : statusWhere.status === PostStatus.PUBLISHED ? newest
    : [{ updatedAt: "desc" }];

  if (pagination.enabled) {
    const [items, total] = await Promise.all([
      prisma.post.findMany({
        where,
        include: { author: { select: PUBLIC_USER_SELECT } },
        orderBy,
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.post.count({ where }),
    ]);
    return res.json({ items, page: pagination.page, pageSize: pagination.pageSize, total, totalPages: Math.max(1, Math.ceil(total / pagination.pageSize)) });
  }

  const posts = await prisma.post.findMany({
    where,
    include: { author: { select: PUBLIC_USER_SELECT } },
    orderBy,
  });
  res.json(posts);
});

// Hashtags em uso nos artigos publicados, para os filtros de /articles.
app.get("/api/posts/tags", async (_req, res) => {
  setPublicCache(res, 60, 300);
  const posts = await prisma.post.findMany({ where: { status: PostStatus.PUBLISHED }, select: { tags: true } });
  const counts = new Map<string, number>();
  for (const tag of posts.flatMap((post) => post.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  res.json([...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)));
});

// Anúncios no Discord público (server/services/discordAnnouncements.ts): carregados só quando há o que anunciar.
function queueDiscordArticleAnnouncement(articleId: string) {
  void import("./services/discordAnnouncements.ts").then(({ announcePublishedArticle, queueDiscordAnnouncement }) =>
    queueDiscordAnnouncement("artigo", () => announcePublishedArticle(prisma, articleId)),
  );
}

function queueDiscordEventAnnouncement(eventId: string) {
  void import("./services/discordAnnouncements.ts").then(({ announceHostedEvent, queueDiscordAnnouncement }) =>
    queueDiscordAnnouncement("evento", () => announceHostedEvent(prisma, eventId, () => computeHostedEventStandings(eventId))),
  );
}

function queueDiscordTournamentAnnouncement(tournamentId: string) {
  void import("./services/discordAnnouncements.ts").then(({ announceTournament, queueDiscordAnnouncement }) =>
    queueDiscordAnnouncement("torneio", () => announceTournament(prisma, tournamentId)),
  );
}

// Artigo publicado vira rascunho de post do Instagram (capa + resumo), para aprovar no painel/Discord.
// Só com a automação do Instagram ligada; o serviço é carregado aqui para não pesar na subida da API.
function queueArticleInstagramPost(articleId: string) {
  queueDiscordArticleAnnouncement(articleId);
  if (process.env.SOCIAL_SCHEDULER_ENABLED !== "true") return;
  void import("./services/socialPublisherService.ts")
    .then(({ queueArticleSocialDraft }) => queueArticleSocialDraft(prisma, articleId))
    .catch((err) => console.error("[social] não deu para gerar o post do artigo:", err instanceof Error ? err.message : err));
}

/** Nota do instrutor vinda do editor: texto livre, vazio vira null (sem nota). */
function postInstructorNote(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text ? text.slice(0, 8000) : null;
}

app.post("/api/posts", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req: RequestWithUser, res) => {
  const payload = req.body as Record<string, unknown>;
  const title = String(payload.title ?? "").trim();
  if (!title) return res.status(400).json({ error: "Título é obrigatório." });

  const baseSlug = slugify(String(payload.slug || title));
  let slug = baseSlug;
  let suffix = 1;
  while (await prisma.post.findUnique({ where: { slug } })) {
    slug = `${baseSlug}-${suffix++}`;
  }

  const post = await prisma.post.create({
    data: {
      authorId: req.user!.userId,
      title,
      slug,
      excerpt: payload.excerpt ? String(payload.excerpt) : null,
      contentMd: String(payload.contentMd ?? ""),
      coverImage: payload.coverImage ? String(payload.coverImage) : null,
      homeImage: safeImageSrc(payload.homeImage) || null,
      tags: normalizePostTags(payload.tags),
      youtubeUrl: payload.youtubeUrl ? String(payload.youtubeUrl) : null,
      instructorNote: postInstructorNote(payload.instructorNote) ?? null,
      aiDraft: payload.aiDraft === true,
      postType: (payload.postType as any) || "NEWS",
      status: (payload.status as any) || "DRAFT",
      publishedAt: payload.status === "PUBLISHED" ? new Date() : null,
    },
    include: { author: { select: PUBLIC_USER_SELECT } },
  });
  if (post.status === PostStatus.PUBLISHED) {
    queueArticleInstagramPost(post.id);
    publicContentChanged(articlePaths(post.slug, post.contentMd, post.instructorNote));
  }
  res.status(201).json(post);
});

app.put("/api/posts/:id", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const id = String(req.params.id);
  const payload = req.body as Record<string, unknown>;
  const title = String(payload.title ?? "").trim();
  if (!title) return res.status(400).json({ error: "Título é obrigatório." });

  const current = await prisma.post.findUnique({ where: { id } });
  if (!current) return res.status(404).json({ error: "Post não encontrado." });

  const desiredSlug = slugify(String(payload.slug || title));
  let slug = desiredSlug;
  let suffix = 1;
  while (true) {
    const found = await prisma.post.findUnique({ where: { slug } });
    if (!found || found.id === id) break;
    slug = `${desiredSlug}-${suffix++}`;
  }

  const post = await prisma.post.update({
    where: { id },
    data: {
      title,
      slug,
      excerpt: payload.excerpt ? String(payload.excerpt) : null,
      contentMd: String(payload.contentMd ?? ""),
      coverImage: payload.coverImage ? String(payload.coverImage) : null,
      homeImage: safeImageSrc(payload.homeImage) || null,
      tags: payload.tags === undefined ? current.tags : normalizePostTags(payload.tags),
      youtubeUrl: payload.youtubeUrl ? String(payload.youtubeUrl) : null,
      instructorNote: payload.instructorNote === undefined ? current.instructorNote : postInstructorNote(payload.instructorNote),
      aiDraft: typeof payload.aiDraft === "boolean" ? payload.aiDraft : current.aiDraft,
      postType: (payload.postType as any) || current.postType,
      status: (payload.status as any) || current.status,
      publishedAt: payload.status === "PUBLISHED" ? current.publishedAt ?? new Date() : payload.status === "DRAFT" ? null : current.publishedAt,
    },
    include: { author: { select: PUBLIC_USER_SELECT } },
  });
  if (post.status === PostStatus.PUBLISHED && current.status !== PostStatus.PUBLISHED) queueArticleInstagramPost(post.id);
  // publicado, editado ou despublicado: HTML guardado e sitemap seguem o status novo (e o slug antigo, se mudou)
  if (post.status === PostStatus.PUBLISHED || current.status === PostStatus.PUBLISHED) {
    publicContentChanged([
      ...articlePaths(post.slug, post.contentMd, post.instructorNote, current.contentMd, current.instructorNote),
      ...(current.slug !== post.slug ? articlePaths(current.slug) : []),
    ]);
  }
  res.json(post);
});

app.delete("/api/posts/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  const removed = await prisma.post.delete({ where: { id } });
  if (removed.status === PostStatus.PUBLISHED) publicContentChanged(articlePaths(removed.slug, removed.contentMd, removed.instructorNote));
  res.status(204).send();
});

// Leitor público (ArticleDetailPage) -- busca por slug. Rascunho/revisão só é visível pra
// quem tem ADMIN/EDITOR (preview do próprio CMS antes de publicar), mesma regra da listagem.
app.get("/api/posts/slug/:slug", authOptional, async (req: RequestWithUser, res) => {
  const slug = String(req.params.slug);
  const post = await prisma.post.findUnique({ where: { slug }, include: { author: { select: PUBLIC_USER_SELECT } } });
  if (!post) return res.status(404).json({ error: "Artigo não encontrado." });
  const isEditor = req.user?.role === UserRole.ADMIN || req.user?.role === UserRole.EDITOR;
  if (post.status !== PostStatus.PUBLISHED && !isEditor) return res.status(404).json({ error: "Artigo não encontrado." });
  setPublicCache(res, 20, 90);
  res.json(post);
});

/** carta que o público vê: prévia ainda não aprovada e spoiler sem a revelação completa ficam inativas */
const PUBLIC_CARD_WHERE = { isActive: true } satisfies Prisma.CardWhereInput;

app.get("/api/sets", async (_req, res) => {
  setPublicCache(res, 60, 300);
  const sets = await prisma.cardSet.findMany({ where: { isActive: true }, include: { _count: { select: { cards: { where: PUBLIC_CARD_WHERE } } } }, orderBy: { code: "asc" } });
  res.json(sets);
});

// Listagem de gestão do admin -- ao contrário de GET /api/sets (só ativos, uso público),
// essa traz TUDO (incluindo ocultados), pra permitir localizar e reativar uma coleção
// que foi ocultada por engano. Precisa vir antes de /api/sets/:code, senão "admin" seria
// interpretado como um código de coleção.
app.get("/api/sets/admin", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (_req, res) => {
  setPrivateCache(res, 5, 20);
  const sets = await prisma.cardSet.findMany({ include: { _count: { select: { cards: true } } }, orderBy: [{ isActive: "desc" }, { code: "asc" }] });
  res.json(sets);
});

app.get("/api/sets/:code", async (req, res) => {
  setPublicCache(res, 30, 120);
  const code = String(req.params.code);
  const set = await prisma.cardSet.findFirst({
    where: { code, isActive: true },
    include: {
      cards: {
        where: PUBLIC_CARD_WHERE,
        include: { rulings: true },
        orderBy: [{ code: "asc" }],
      },
      _count: { select: { cards: { where: PUBLIC_CARD_WHERE } } },
    },
  });
  if (!set) return res.status(404).json({ error: "Coleção não encontrada." });
  res.json(set);
});

app.post("/api/sets", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const payload = req.body as SetInput;
  const setMap = await upsertSets([payload]);
  const created = await prisma.cardSet.findUnique({ where: { id: setMap.get(payload.code)! } });
  res.status(201).json(created);
});

app.put("/api/sets/:id", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.cardSet.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Coleção não encontrada." });
  // Faz merge com o registro existente campo a campo (em vez de só espalhar req.body por
  // cima) -- upsertSets escreve TODOS os campos incondicionalmente, então um PUT parcial
  // (ex: só { isActive: true } pra reativar uma coleção ocultada) sem esse merge apagaria
  // o resto dos dados. Sempre reativa (isActive: true já é fixo dentro de upsertSets),
  // então isso também serve como o botão "Reativar" do admin.
  const body = req.body as Partial<SetInput>;
  const payload: SetInput = {
    code: body.code || existing.code,
    nameEn: body.nameEn ?? existing.nameEn,
    namePt: body.namePt ?? existing.namePt ?? undefined,
    officialUrl: body.officialUrl ?? existing.officialUrl,
    releaseDate: body.releaseDate ?? existing.releaseDate,
    coverImage: body.coverImage ?? existing.coverImage,
    shortDescription: body.shortDescription ?? existing.shortDescription,
    setType: body.setType ?? existing.setType,
    productCodeAlt: body.productCodeAlt ?? existing.productCodeAlt,
    msrpUsd: body.msrpUsd ?? existing.msrpUsd,
    contentSummaryEn: body.contentSummaryEn ?? existing.contentSummaryEn,
    contentSummaryPt: body.contentSummaryPt ?? existing.contentSummaryPt,
    raritySummary: body.raritySummary ?? existing.raritySummary,
    productNotes: body.productNotes ?? existing.productNotes,
    sourceTitles: body.sourceTitles ?? existing.sourceTitles,
    starterDeckVariantOf: body.starterDeckVariantOf ?? existing.starterDeckVariantOf,
    metadataJson: body.metadataJson ?? existing.metadataJson,
    seasonId: body.seasonId === undefined ? existing.seasonId : body.seasonId,
  };
  const setMap = await upsertSets([payload]);
  const updated = await prisma.cardSet.findUnique({ where: { id: setMap.get(payload.code)! } });
  res.json(updated);
});

app.delete("/api/sets/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.cardSet.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Coleção não encontrada." });
  await prisma.cardSet.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
  res.status(204).send();
});

/* ---------------------------------------------------------------------------
 * Season -- temporada de metagame de verdade (código/nome/datas + flag "atual"),
 * relacionada a CardSet (uma season pode juntar mais de um lançamento, ex: GD05 +
 * starters de setembro) e a Tournament/HostedEvent. Só uma Season deve ter
 * isCurrent=true por vez -- garantido aqui em transação, não em constraint SQL.
 * Tudo que não pertence à season atual é tratado como "legado" nas leituras de
 * metagame (GET /api/stats/metagame), sem precisar mover ou apagar nada.
 * ------------------------------------------------------------------------- */

/* Rotação por Season (src/lib/format-rotation.ts): o formato do site é o `legalSetCodes` da Season atual.
 * Em cache por 1 min e invalidado quando o admin mexe numa Season. */
let formatRuleCache: { rule: FormatRule; at: number } | null = null;
function invalidateFormatRule() {
  formatRuleCache = null;
}
async function loadFormatRule(): Promise<FormatRule> {
  if (formatRuleCache && Date.now() - formatRuleCache.at < 60_000) return formatRuleCache.rule;
  const current = await prisma.season.findFirst({ where: { isCurrent: true }, select: { code: true, name: true, legalSetCodes: true } });
  const rule: FormatRule = current
    ? { seasonCode: current.code, seasonName: current.name, legalSetCodes: normalizeLegalSetCodes(current.legalSetCodes) }
    : NO_ROTATION;
  formatRuleCache = { rule, at: Date.now() };
  return rule;
}
/** cartas de um deck salvo fora do formato atual (com a coleção de cada impressão usada) */
async function deckFormatIssues(deckId: string): Promise<{ rule: FormatRule; issues: FormatIssue[] }> {
  const rule = await loadFormatRule();
  if (!hasRotation(rule)) return { rule, issues: [] };
  const items = await prisma.deckItem.findMany({
    where: { deckId },
    select: { section: true, card: { select: { code: true, nameEn: true, cardType: true, set: { select: { code: true } } } } },
  });
  const cards = items
    .filter((i) => i.card)
    .map((i) => ({ code: i.card!.code, name: i.card!.nameEn, cardType: i.card!.cardType, printSetCodes: [i.card!.set?.code] }));
  return { rule, issues: formatIssues(cards, rule) };
}

app.get("/api/format/current", async (_req, res) => {
  setPublicCache(res, 60, 300);
  res.json(await loadFormatRule());
});

app.get("/api/seasons", async (_req, res) => {
  setPublicCache(res, 60, 300);
  const seasons = await prisma.season.findMany({ orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }] });
  res.json(seasons);
});

app.post("/api/seasons", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const body = req.body as SeasonInput;
  if (!body.code?.trim() || !body.name?.trim()) return res.status(400).json({ error: "Código e nome são obrigatórios." });
  const season = await prisma.season.create({
    data: {
      code: body.code.trim(),
      name: body.name.trim(),
      startDate: toDateOrNull(body.startDate),
      endDate: toDateOrNull(body.endDate),
      notes: body.notes || null,
      legalSetCodes: normalizeLegalSetCodes(body.legalSetCodes),
    },
  });
  invalidateFormatRule();
  res.status(201).json(season);
});

app.put("/api/seasons/:id", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.season.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Temporada não encontrada." });
  const body = req.body as Partial<SeasonInput>;
  const season = await prisma.season.update({
    where: { id },
    data: {
      code: body.code?.trim() || existing.code,
      name: body.name?.trim() || existing.name,
      startDate: body.startDate === undefined ? existing.startDate : toDateOrNull(body.startDate),
      endDate: body.endDate === undefined ? existing.endDate : toDateOrNull(body.endDate),
      notes: body.notes === undefined ? existing.notes : (body.notes || null),
      legalSetCodes: body.legalSetCodes === undefined ? existing.legalSetCodes : normalizeLegalSetCodes(body.legalSetCodes),
    },
  });
  invalidateFormatRule();
  res.json(season);
});

// Marca essa Season como a atual e desmarca qualquer outra -- ação explícita do
// admin (ex: "saiu a GD06, agora é a season atual"). A partir daqui, tudo que
// ficou associado a seasons anteriores passa a contar como legado nas leituras de
// metagame, sem precisar mexer em nenhum registro histórico.
app.put("/api/seasons/:id/set-current", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.season.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Temporada não encontrada." });
  const [, season] = await prisma.$transaction([
    prisma.season.updateMany({ where: { isCurrent: true, id: { not: id } }, data: { isCurrent: false } }),
    prisma.season.update({ where: { id }, data: { isCurrent: true } }),
  ]);
  invalidateFormatRule();
  res.json(season);
});

app.delete("/api/seasons/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.season.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Temporada não encontrada." });
  // Sem soft-delete aqui (Season não tem isActive/deletedAt, igual TournamentEntry) --
  // CardSet/Tournament/HostedEvent vinculados ficam com seasonId=null (onDelete: SetNull),
  // não perdem nenhum outro dado.
  await prisma.season.delete({ where: { id } });
  res.status(204).send();
});

app.get("/api/taxonomies", async (req, res) => {
  setPublicCache(res, 60, 300);
  const kind = req.query.kind ? normalizeTaxonomyKind(req.query.kind) : undefined;
  const items = await prisma.taxonomyEntry.findMany({
    where: { isActive: true, ...(kind ? { kind } : {}) },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
  });
  res.json(items);
});

// Listagem de gestão do admin -- mesmo raciocínio de GET /api/sets/admin: traz ocultados
// junto, pra dar pra ver e reativar uma trait/série que foi ocultada por engano (a rota
// pública acima nunca devolve isso, de propósito, pra não vazar taxonomia desativada nos
// filtros/autocomplete do site).
app.get("/api/taxonomies/admin", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  setPrivateCache(res, 5, 20);
  const kind = req.query.kind ? normalizeTaxonomyKind(req.query.kind) : undefined;
  const items = await prisma.taxonomyEntry.findMany({
    where: { ...(kind ? { kind } : {}) },
    orderBy: [{ isActive: "desc" }, { kind: "asc" }, { name: "asc" }],
  });
  res.json(items);
});

app.post("/api/taxonomies", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const kind = normalizeTaxonomyKind(req.body.kind);
  const typedName = String(req.body.name || "").trim();
  if (!typedName) return res.status(400).json({ error: "Nome é obrigatório." });
  const name = kind === TaxonomyKind.SOURCE_TITLE ? canonicalSeriesName(typedName) : typedName;
  const item = await prisma.taxonomyEntry.upsert({
    where: { kind_name: { kind, name } },
    // Reativa sempre (isActive/deletedAt) -- sem isso, recadastrar um nome que já tinha
    // sido ocultado batia no unique constraint e caía no "update" mantendo isActive:false
    // pra sempre, um jeito confuso de um registro nunca mais reaparecer mesmo depois de
    // "recriado".
    update: { description: req.body.description || null, coverImage: req.body.coverImage || null, officialUrl: req.body.officialUrl || null, metadataJson: req.body.metadataJson || Prisma.JsonNull, isActive: true, deletedAt: null },
    create: { kind, name, slug: slugify(name), description: req.body.description || null, coverImage: req.body.coverImage || null, officialUrl: req.body.officialUrl || null, metadataJson: req.body.metadataJson || Prisma.JsonNull },
  });
  res.status(201).json(item);
});

app.put("/api/taxonomies/:id", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.taxonomyEntry.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Registro não encontrado." });
  const name = String(req.body.name || existing.name).trim();
  const nextActive = typeof req.body.isActive === "boolean" ? req.body.isActive : existing.isActive;
  const updated = await prisma.taxonomyEntry.update({
    where: { id },
    data: {
      kind: req.body.kind ? normalizeTaxonomyKind(req.body.kind) : existing.kind,
      name,
      slug: slugify(name),
      description: req.body.description ?? existing.description,
      coverImage: req.body.coverImage ?? existing.coverImage,
      officialUrl: req.body.officialUrl ?? existing.officialUrl,
      metadataJson: req.body.metadataJson ?? existing.metadataJson ?? Prisma.JsonNull,
      isActive: nextActive,
      deletedAt: nextActive ? null : (existing.deletedAt ?? new Date()),
    },
  });
  res.json(updated);
});

app.delete("/api/taxonomies/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  await prisma.taxonomyEntry.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
  res.status(204).send();
});

app.get("/api/cards/:id/relations", async (req, res) => {
  setPublicCache(res, 30, 120);
  const id = String(req.params.id);
  const codeCandidate = id.trim().toUpperCase();
  let cardModelId: string | null;
  const model = await prisma.cardModel.findFirst({ where: { OR: [{ id }, { code: codeCandidate }] }, select: { id: true } });
  if (model) {
    cardModelId = model.id;
  } else {
    const print = await prisma.card.findFirst({ where: { OR: [{ id }, { code: codeCandidate }] }, orderBy: { isPrimaryPrint: "desc" }, select: { cardModelId: true } });
    cardModelId = print?.cardModelId ?? null;
  }
  if (!cardModelId) return res.status(404).json({ error: "Carta não encontrada." });

  const primaryPrintInclude = { prints: { where: { isActive: true }, include: { set: true }, orderBy: [{ isPrimaryPrint: "desc" as const }, { createdAt: "asc" as const }], take: 1 } };
  const flattenModel = (relation: any, key: "sourceModel" | "targetModel") => {
    const model = relation[key];
    const print = model?.prints?.[0];
    const { prints: _prints, ...modelFields } = model || {};
    return { ...relation, relatedCard: print ? { ...print, ...modelFields, id: print.id } : null };
  };

  const [outgoingRaw, incomingRaw] = await Promise.all([
    prisma.cardRelation.findMany({ where: { sourceModelId: cardModelId, isActive: true }, include: { targetModel: { include: primaryPrintInclude } }, orderBy: [{ relationType: "asc" }, { createdAt: "desc" }] }),
    prisma.cardRelation.findMany({ where: { targetModelId: cardModelId, isActive: true }, include: { sourceModel: { include: primaryPrintInclude } }, orderBy: [{ relationType: "asc" }, { createdAt: "desc" }] }),
  ]);
  const outgoing = outgoingRaw.map((relation) => flattenModel(relation, "targetModel")).filter((relation) => relation.relatedCard);
  const incoming = incomingRaw.map((relation) => flattenModel(relation, "sourceModel")).filter((relation) => relation.relatedCard);
  res.json({ outgoing, incoming });
});

app.post("/api/cards/:id/relations", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const sourceCardId = String(req.params.id);
  const { targetCardId, relationType, notePt, sourceUrl } = req.body as { targetCardId?: string; relationType?: string; notePt?: string; sourceUrl?: string };
  if (!targetCardId || !relationType) return res.status(400).json({ error: "Carta de destino e tipo de relação são obrigatórios." });
  if (sourceCardId === targetCardId) return res.status(400).json({ error: "Uma carta não pode se relacionar consigo mesma." });
  if (!Object.values(CardRelationType).includes(relationType as CardRelationType)) return res.status(400).json({ error: "Tipo de relação inválido." });
  const [sourceCard, targetCard] = await Promise.all([prisma.card.findUnique({ where: { id: sourceCardId }, select: { cardModelId: true } }), prisma.card.findUnique({ where: { id: targetCardId }, select: { cardModelId: true } })]);
  if (!sourceCard?.cardModelId || !targetCard?.cardModelId) return res.status(404).json({ error: "Uma das impressões selecionadas não tem carta-modelo associada (rode a migração de dado antes)." });
  if (sourceCard.cardModelId === targetCard.cardModelId) return res.status(400).json({ error: "Essas impressões pertencem à mesma carta — não é possível criar relação consigo mesma." });
  const relation = await prisma.cardRelation.upsert({
    where: { sourceModelId_targetModelId_relationType: { sourceModelId: sourceCard.cardModelId, targetModelId: targetCard.cardModelId, relationType: relationType as CardRelationType } },
    update: { notePt: notePt?.trim() || null, sourceUrl: sourceUrl?.trim() || null, isActive: true, deletedAt: null },
    create: { sourceModelId: sourceCard.cardModelId, targetModelId: targetCard.cardModelId, relationType: relationType as CardRelationType, notePt: notePt?.trim() || null, sourceUrl: sourceUrl?.trim() || null },
  });
  res.status(201).json(relation);
});

app.delete("/api/cards/:id/relations/:relationId", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const sourceCardId = String(req.params.id);
  const sourceCard = await prisma.card.findUnique({ where: { id: sourceCardId }, select: { cardModelId: true } });
  if (!sourceCard?.cardModelId) return res.status(404).json({ error: "Carta não encontrada." });
  const relation = await prisma.cardRelation.findFirst({ where: { id: String(req.params.relationId), sourceModelId: sourceCard.cardModelId } });
  if (!relation) return res.status(404).json({ error: "Relação não encontrada." });
  await prisma.cardRelation.update({ where: { id: relation.id }, data: { isActive: false, deletedAt: new Date() } });
  res.status(204).send();
});

app.get("/api/cards", async (req, res) => {
  setPublicCache(res, 20, 90);
  const q = normalizeQueryValue(req.query.q ?? req.query.search);
  const colors = normalizeMultiQueryValue(req.query.color);
  const cardType = normalizeQueryValue(req.query.cardType);
  const mediaQuery = normalizeQueryValue(req.query.media ?? req.query.series);
  const media = mediaQuery && canonicalSeriesName(mediaQuery); // link antigo com o outro nome da série continua valendo
  const traits = normalizeMultiQueryValue(req.query.trait);
  const keywordQuery = normalizeQueryValue(req.query.keyword);
  const keyword = keywordQuery && keywordFilterName(keywordQuery);
  const setCode = normalizeQueryValue(req.query.setCode);
  // Expande rótulos canônicos (ex.: "Legend Rare" ou "LR" -> ["Legend Rare", "LR", "LR+", "LR++"])
  // garantindo compatibilidade com buscas diretas via link ou expansão já feita pelo cliente.
  const rawRarities = normalizeMultiQueryValue(req.query.rarity);
  const rarityExpansionMap: Record<string, string[]> = {
    "legend rare": ["Legend Rare", "LR", "LR+", "LR++"],
    "lr": ["Legend Rare", "LR", "LR+", "LR++"],
    "common": ["Common", "C", "C+", "C++"],
    "c": ["Common", "C", "C+", "C++"],
    "uncommon": ["Uncommon", "U", "U+"],
    "u": ["Uncommon", "U", "U+"],
    "rare": ["Rare", "R", "R+"],
    "r": ["Rare", "R", "R+"],
    "super rare": ["Super Rare", "SR", "SR+"],
    "sr": ["Super Rare", "SR", "SR+"],
    "secret": ["Secret", "SEC", "SEC+"],
    "sec": ["Secret", "SEC", "SEC+"],
  };
  const rarities = Array.from(
    new Set(
      rawRarities.flatMap((r) => {
        const key = r.toLowerCase().trim();
        return rarityExpansionMap[key] || [r];
      })
    )
  );
  const status = normalizeQueryValue(req.query.status ?? req.query.legalityStatus);
  const link = normalizeQueryValue(req.query.link);
  const relation = normalizeQueryValue(req.query.relation);
  const ap = parseIntegerFilter(req.query.ap);
  const hp = parseIntegerFilter(req.query.hp);
  const cost = parseIntegerFilter(req.query.cost);
  const level = parseIntegerFilter(req.query.level);
  // "Só aptas" no servidor (antes a página baixava o catálogo inteiro pra filtrar): mesmo veredito do
  // `/api/simulator/card-status` (`isCardPlayable`), em cache até o próximo deploy.
  const playabilityFilter = playabilityWhere(normalizeQueryValue(req.query.playability));
  const sort = normalizeQueryValue(req.query.sort) || "code_asc";
  const pagination = getPagination(req.query, { pageSize: 24, maxPageSize: 100 });

  const printWhere: Prisma.CardWhereInput = {
    isActive: true,
    ...(rarities.length ? { rarity: { in: rarities } } : {}),
    ...(setCode ? { set: { is: { code: setCode } } } : {}),
  };
  const hasPrintFilter = Boolean(rarities.length || setCode);

  // Busca por texto em duas camadas — nome bate primeiro, trait e série preenchem o resto
  // da página (buscar "Marine" traz Zaku Mariner pelo nome e depois as cartas (Marine)).
  // Efeito/piloto ficam de fora de propósito — buscar "Wing" deve trazer as cartas com
  // "Wing" no nome, não qualquer carta cujo efeito cite a palavra.
  const qNameCondition: Prisma.CardModelWhereInput | undefined = q
    ? { OR: [{ code: { contains: q, mode: "insensitive" } }, { nameEn: { contains: q, mode: "insensitive" } }, { namePt: { contains: q, mode: "insensitive" } }] }
    : undefined;
  const qSeriesCondition: Prisma.CardModelWhereInput | undefined = q
    ? { OR: [{ trait: { contains: q, mode: "insensitive" } }, { traits: { has: q } }, { series: { contains: q, mode: "insensitive" } }, { sourceTitle: { contains: q, mode: "insensitive" } }] }
    : undefined;
  const qBroadCondition: Prisma.CardModelWhereInput | undefined = q ? { OR: [qNameCondition!, qSeriesCondition!] } : undefined;

  // Filtros que não dependem de q — reaproveitados nas duas camadas da busca (nome
  // primeiro, série depois) sem repetir a lista inteira duas vezes.
  const restFilters: Prisma.CardModelWhereInput[] = [
    { isActive: true },
    colors.length ? { color: { in: colors } } : {},
    cardType ? (cardType === "COMMAND" || cardType === "COMMAND_PILOT" ? { cardType: { in: [CardType.COMMAND, CardType.COMMAND_PILOT] } } : { cardType: cardType as CardType }) : {},
    media ? { OR: [{ sourceTitle: media }, { series: media }] } : {},
    // trait exata: "contains" no texto fazia "Zeon" trazer Neo Zeon e "UN" trazer qualquer carta com "un" (Gundam…)
    traits.length ? { traits: { hasSome: traits } } : {},
    keyword ? { OR: [{ keywordTags: { has: keyword } }, { triggerKeywords: { has: keyword } }] } : {},
    status ? { legalityStatus: status } : {},
    ap !== undefined ? { ap } : {},
    hp !== undefined ? { hp } : {},
    cost !== undefined ? { cost } : {},
    level !== undefined ? { level } : {},
    link === "has" ? { OR: [{ linkText: { not: null } }, { pilotName: { not: null } }] } : {},
    link === "pilot-card" ? { cardType: CardType.PILOT } : {},
    link === "pilot-reference" ? { AND: [{ cardType: { in: [CardType.COMMAND, CardType.COMMAND_PILOT] } }, { OR: [{ effectEn: { contains: "[Pilot]", mode: "insensitive" } }, { effectPt: { contains: "[Pilot]", mode: "insensitive" } }] }] } : {},
    link === "none" ? { linkText: null, pilotName: null } : {},
    relation === "missing" ? { AND: [{ outgoingRelations: { none: { isActive: true } } }, { incomingRelations: { none: { isActive: true } } }] } : {},
    playabilityFilter,
    relation === "confirmed" ? { OR: [{ outgoingRelations: { some: { isActive: true } } }, { incomingRelations: { some: { isActive: true } } }] } : {},
    hasPrintFilter ? { prints: { some: printWhere } } : {},
  ];

  const where: Prisma.CardModelWhereInput = { AND: [...restFilters, qBroadCondition || {}] };
  const whereNameMatch: Prisma.CardModelWhereInput = { AND: [...restFilters, qNameCondition || {}] };

  const orderByMap: Record<string, Prisma.CardModelOrderByWithRelationInput[]> = {
    code_asc: [{ code: "asc" }, { nameEn: "asc" }],
    code_desc: [{ code: "desc" }, { nameEn: "asc" }],
    name_asc: [{ nameEn: "asc" }, { code: "asc" }],
    name_desc: [{ nameEn: "desc" }, { code: "asc" }],
    ap_asc: [{ ap: "asc" }, { code: "asc" }],
    ap_desc: [{ ap: "desc" }, { code: "asc" }],
    hp_asc: [{ hp: "asc" }, { code: "asc" }],
    hp_desc: [{ hp: "desc" }, { code: "asc" }],
    cost_asc: [{ cost: "asc" }, { code: "asc" }],
    cost_desc: [{ cost: "desc" }, { code: "asc" }],
    level_asc: [{ level: "asc" }, { code: "asc" }],
    level_desc: [{ level: "desc" }, { code: "asc" }],
    updated_desc: [{ updatedAt: "desc" }, { code: "asc" }],
    updated_asc: [{ updatedAt: "asc" }, { code: "asc" }],
    created_desc: [{ createdAt: "desc" }, { code: "asc" }, { id: "asc" }],
    created_asc: [{ createdAt: "asc" }, { code: "asc" }, { id: "asc" }],
    // rarity_* não existe mais em CardModel (raridade é por impressão) — cai no default.
  };
  const orderBy = orderByMap[sort] || orderByMap.code_asc;

  const printInclude = {
    prints: {
      where: hasPrintFilter ? printWhere : { isActive: true },
      include: { set: true },
      orderBy: [{ isPrimaryPrint: "desc" as const }, { createdAt: "asc" as const }],
      take: 1,
    },
    _count: { select: { prints: { where: { isActive: true } } } },
  };

  // "Achata" CardModel + a impressão representativa (a que bate com o filtro de raridade/
  // coleção quando houver, senão a impressão primária) num objeto só, no mesmo formato que
  // o front-end já espera de uma "carta" — evita reescrever CardsPage/CardDetailPage juntos
  // nesta mesma resposta. `id` é sempre o id do CardModel; `printId` é a impressão exibida.
  const flattenModel = (model: any) => {
    const print = model.prints[0];
    const { prints: _prints, _count, ...modelFields } = model;
    return { ...modelFields, ...print, id: model.id, printId: print?.id ?? null, printCount: _count?.prints ?? 0 };
  };

  if (pagination.enabled && sort === "set_desc") {
    // a coleção sai do prefixo do código e a data de lançamento da tabela de coleções: ordem montada aqui. Com busca,
    // quem bate no nome continua na frente e o resto (trait/série) vem depois, cada grupo na mesma ordem.
    const [dates, nameRows, allRows] = await Promise.all([
      setReleaseDates(),
      q ? prisma.cardModel.findMany({ where: whereNameMatch, select: { id: true, code: true } }) : Promise.resolve([]),
      prisma.cardModel.findMany({ where, select: { id: true, code: true } }),
    ]);
    const nameIds = new Set(nameRows.map((row) => row.id));
    const ordered = [...sortLatestSetFirst(nameRows, dates), ...sortLatestSetFirst(allRows.filter((row) => !nameIds.has(row.id)), dates)];
    const pageIds = ordered.slice(pagination.skip, pagination.skip + pagination.take).map((row) => row.id);
    const found = await prisma.cardModel.findMany({ where: { id: { in: pageIds } }, include: printInclude });
    const byId = new Map(found.map((model) => [model.id, model]));
    const items = pageIds.flatMap((id) => byId.get(id) ?? []);
    return res.json({ items: items.map(flattenModel), page: pagination.page, pageSize: pagination.pageSize, total: ordered.length, totalPages: Math.max(1, Math.ceil(ordered.length / pagination.pageSize)) });
  }

  if (pagination.enabled) {
    // Com busca textual ativa, nome bate primeiro (over-fetch até skip+take e corta),
    // série preenche o resto da página — sem isso, buscar "Wing" trazia qualquer carta
    // da série Gundam Wing mesmo sem "Wing" no nome, com peso igual a quem batia no nome.
    if (q) {
      const need = pagination.skip + pagination.take;
      const [nameMatches, total] = await Promise.all([
        prisma.cardModel.findMany({ where: whereNameMatch, include: printInclude, orderBy, take: need }),
        prisma.cardModel.count({ where }),
      ]);
      let combined = nameMatches;
      if (nameMatches.length < need) {
        const remaining = need - nameMatches.length;
        const excludeIds = nameMatches.map((m) => m.id);
        const otherMatches = await prisma.cardModel.findMany({
          where: { AND: [where, { id: { notIn: excludeIds } }] },
          include: printInclude,
          orderBy,
          take: remaining,
        });
        combined = [...nameMatches, ...otherMatches];
      }
      const items = combined.slice(pagination.skip, pagination.skip + pagination.take);
      return res.json({ items: items.map(flattenModel), page: pagination.page, pageSize: pagination.pageSize, total, totalPages: Math.max(1, Math.ceil(total / pagination.pageSize)) });
    }

    if (sort === "created_desc") {
      // cada carga grava as cartas com milissegundos de diferença: a ordem por dia + código só dá para montar aqui
      const rows = await prisma.cardModel.findMany({ where, select: { id: true, code: true, createdAt: true } });
      const pageIds = sortNewestFirstByCode(rows).slice(pagination.skip, pagination.skip + pagination.take).map((row) => row.id);
      const found = await prisma.cardModel.findMany({ where: { id: { in: pageIds } }, include: printInclude });
      const byId = new Map(found.map((model) => [model.id, model]));
      const items = pageIds.flatMap((id) => byId.get(id) ?? []);
      return res.json({ items: items.map(flattenModel), page: pagination.page, pageSize: pagination.pageSize, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / pagination.pageSize)) });
    }

    const [items, total] = await Promise.all([
      prisma.cardModel.findMany({ where, include: printInclude, orderBy, skip: pagination.skip, take: pagination.take }),
      prisma.cardModel.count({ where }),
    ]);
    return res.json({ items: items.map(flattenModel), page: pagination.page, pageSize: pagination.pageSize, total, totalPages: Math.max(1, Math.ceil(total / pagination.pageSize)) });
  }

  const cacheKey = req.originalUrl;
  const cached = cardsListCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CARDS_LIST_CACHE_MS) return res.json(cached.body);
  const models = await prisma.cardModel.findMany({ where, include: printInclude, orderBy });
  const sorted = sort === "created_desc" ? sortNewestFirstByCode(models) : sort === "set_desc" ? sortLatestSetFirst(models, await setReleaseDates()) : models;
  const body = sorted.map(flattenModel);
  if (cardsListCache.size >= CARDS_LIST_CACHE_MAX) cardsListCache.delete(cardsListCache.keys().next().value as string);
  cardsListCache.set(cacheKey, { at: Date.now(), body });
  res.json(body);
});

app.get("/api/cards/filters", async (_req, res) => {
  setPublicCache(res, 300, 900);
  const activeCards: Prisma.CardWhereInput = { isActive: true };
  const missingRelationWhere = (cardType: CardType | CardType[]): Prisma.CardModelWhereInput => ({
    isActive: true,
    cardType: Array.isArray(cardType) ? { in: cardType } : cardType,
    AND: [{ outgoingRelations: { none: { isActive: true } } }, { incomingRelations: { none: { isActive: true } } }],
  });
  // CardModel já tem 1 linha por code (por construção, ver docs/13-migracao-cardmodel.md)
  // — não precisa mais de distinct manual pra evitar contar reimpressão como pendência
  // separada, como era necessário antes da migração pra CardModel.
  const countMissingByCode = async (cardType: CardType | CardType[]) => prisma.cardModel.count({ where: missingRelationWhere(cardType) });
  const [colorsRaw, typesRaw, raritiesRaw, statusesRaw, mediaRows, traitRows, sets, keywordRows, pilotsMissing, unitsMissing, commandsMissing] = await Promise.all([
    prisma.card.findMany({ where: activeCards, select: { color: true }, distinct: ["color"], orderBy: { color: "asc" } }),
    prisma.card.findMany({ where: activeCards, select: { cardType: true }, distinct: ["cardType"], orderBy: { cardType: "asc" } }),
    prisma.card.findMany({ where: { ...activeCards, rarity: { not: null } }, select: { rarity: true }, distinct: ["rarity"], orderBy: { rarity: "asc" } }),
    prisma.card.findMany({ where: { ...activeCards, legalityStatus: { not: null } }, select: { legalityStatus: true }, distinct: ["legalityStatus"], orderBy: { legalityStatus: "asc" } }),
    prisma.card.findMany({ where: activeCards, select: { sourceTitle: true, series: true } }),
    prisma.card.findMany({ where: activeCards, select: { traits: true } }),
    prisma.cardSet.findMany({ where: { isActive: true }, select: { code: true, namePt: true, nameEn: true, releaseDate: true }, orderBy: { code: "asc" } }),
    prisma.card.findMany({ where: activeCards, select: { keywordTags: true, triggerKeywords: true } }),
    countMissingByCode(CardType.PILOT),
    countMissingByCode(CardType.UNIT),
    countMissingByCode([CardType.COMMAND, CardType.COMMAND_PILOT]),
  ]);

  // só série que tem carta, um nome por série (cadastro sem carta virava opção vazia)
  const media = Array.from(new Set(mediaRows.flatMap((item) => [item.sourceTitle, item.series]).filter((name): name is string => Boolean(name)).map(canonicalSeriesName))).sort();
  const keywordSet = new Set(keywordRows.flatMap((row) => [...row.keywordTags, ...row.triggerKeywords]));

  res.json({
    colors: colorsRaw.map((item) => item.color).filter(Boolean),
    cardTypes: Array.from(new Set(typesRaw.map((item) => item.cardType === CardType.COMMAND_PILOT ? CardType.COMMAND : item.cardType))).sort(),
    rarities: raritiesRaw.map((item) => item.rarity).filter(Boolean),
    statuses: statusesRaw.map((item) => item.legalityStatus).filter(Boolean),
    media,
    series: media,
    // só trait que existe em carta ativa: nome de taxonomia sem carta ("Celestial Being", a carta usa "CB") e o "-" de
    // carta sem trait viravam opção que não trazia nada
    traits: Array.from(new Set(traitRows.flatMap((item) => item.traits))).filter((trait) => trait.trim() && trait.trim() !== "-").sort(),
    keywords: [...[...EFFECT_KEYWORDS].sort(), ...TRIGGER_KEYWORDS].filter((name) => keywordSet.has(name)),
    sets,
    missingRelationCounts: { PILOT: pilotsMissing, UNIT: unitsMissing, COMMAND: commandsMissing },
  });
});

// Listagem de Unidades LR para o Carrossel de Carta Principal (Exburst style)
// Listagem de Unidades LR para o Carrossel de Carta Principal (Deduplicadas por código único)
app.get("/api/cards/main-lr-units", async (_req, res) => {
  setPublicCache(res, 60, 300);
  try {
    const cards = await prisma.card.findMany({
      where: {
        isActive: true,
        rarity: { in: ["Legend Rare", "LR", "LR+", "LR++"] },
        cardType: "UNIT",
        OR: [{ imageUrl: { not: null } }, { imageMediumUrl: { not: null } }],
      },
      distinct: ["code"],
      orderBy: [{ code: "asc" }, { isPrimaryPrint: "desc" }],
      select: {
        id: true,
        code: true,
        nameEn: true,
        namePt: true,
        cost: true,
        level: true,
        color: true,
        rarity: true,
        imageUrl: true,
        imageMediumUrl: true,
        thumbUrl: true,
      },
    });

    // Limpa sufixos de variantes nos nomes para exibição tática canônica
    const cleanedCards = cards.map((c) => ({
      ...c,
      nameEn: c.nameEn.replace(/\s*\((?:LR\+*|GD\d+|ST\d+)[^)]*\)/gi, "").trim(),
      namePt: c.namePt
        ? c.namePt.replace(/\s*\((?:LR\+*|GD\d+|ST\d+)[^)]*\)/gi, "").trim()
        : c.nameEn.replace(/\s*\((?:LR\+*|GD\d+|ST\d+)[^)]*\)/gi, "").trim(),
    }));

    res.json(cleanedCards);
  } catch (error) {
    console.error("Erro ao listar unidades LR principais:", error);
    res.status(500).json({ error: "Falha ao listar unidades LR." });
  }
});

// Métricas de uso de cartas no metagame para o deck aberto
app.post("/api/cards/usage-stats", async (req, res) => {
  try {
    const cardCodes = Array.isArray(req.body?.cardCodes) ? req.body.cardCodes.filter((code: unknown) => typeof code === "string").slice(0, 200) : [];
    if (!cardCodes.length) return res.json({});

    const eligibleDecks = await fetchEligibleDecks(prisma);
    const totalDecks = Math.max(1, eligibleDecks.length);

    const deckSetByCode = new Map<string, Set<string>>();
    const totalCopiesByCode = new Map<string, number>();
    const copyCountsByCode = new Map<string, Record<1 | 2 | 3 | 4, number>>();

    for (const deck of eligibleDecks) {
      for (const item of deck.items) {
        const code = item.card.code;
        if (!deckSetByCode.has(code)) deckSetByCode.set(code, new Set());
        deckSetByCode.get(code)!.add(deck.id);
        totalCopiesByCode.set(code, (totalCopiesByCode.get(code) || 0) + (item.quantity || 1));

        if (!copyCountsByCode.has(code)) {
          copyCountsByCode.set(code, { 1: 0, 2: 0, 3: 0, 4: 0 });
        }
        const qty = Math.min(4, Math.max(1, item.quantity || 1)) as 1 | 2 | 3 | 4;
        copyCountsByCode.get(code)![qty] += 1;
      }
    }

    const statsMap: Record<
      string,
      {
        deckCount: number;
        totalDecks: number;
        presenceRate: number; // 0..100
        avgCopies: number;
        tier: "STAPLE" | "KEY" | "COMMON" | "TECH";
        copyCounts: Record<1 | 2 | 3 | 4, number>;
      }
    > = {};

    for (const code of cardCodes) {
      const decks = deckSetByCode.get(code)?.size || 0;
      const totalCopies = totalCopiesByCode.get(code) || 0;
      const presenceRate = Number(((decks / totalDecks) * 100).toFixed(1));
      const avgCopies = decks > 0 ? Number((totalCopies / decks).toFixed(1)) : 0;

      let tier: "STAPLE" | "KEY" | "COMMON" | "TECH" = "TECH";
      if (presenceRate >= 75) tier = "STAPLE";
      else if (presenceRate >= 50) tier = "KEY";
      else if (presenceRate >= 25) tier = "COMMON";

      statsMap[code] = {
        deckCount: decks,
        totalDecks,
        presenceRate,
        avgCopies,
        tier,
        copyCounts: copyCountsByCode.get(code) || { 1: 0, 2: 0, 3: 0, 4: 0 },
      };
    }

    res.json(statsMap);
  } catch (err) {
    console.error("Erro ao calcular usage-stats:", err);
    res.status(500).json({ error: "Falha ao calcular estatísticas de uso." });
  }
});

// A mesma pergunta pode ter sido gravada uma vez por impressão (ex.: GD01-001 tinha a FAQ na impressão
// principal e na gêmea do TCGplayer) -- a página da carta mostra cada pergunta uma vez só.
function dedupeRulings<T extends { questionEn: string | null; questionPt: string | null; title: string }>(rulings: T[]): T[] {
  const seen = new Set<string>();
  return rulings.filter((r) => {
    const key = (r.questionEn || r.questionPt || r.title).trim().toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

app.get("/api/cards/:id", async (req, res) => {
  setPublicCache(res, 30, 120);
  const id = String(req.params.id);
  const codeCandidate = id.trim().toUpperCase();
  const requestedPrintId = normalizeQueryValue(req.query.print);

  let model = await prisma.cardModel.findFirst({
    where: { OR: [{ id }, { code: codeCandidate }] },
    include: { prints: { where: { isActive: true }, include: { set: true }, orderBy: [{ isPrimaryPrint: "desc" }, { createdAt: "asc" }] }, rulings: { where: { isActive: true } } },
  });

  // Compatibilidade: se o :id passado for de uma impressão específica (ex: link salvo de
  // binder/deck, de antes desse redesenho, ou código da carta), resolve pro CardModel dela.
  if (!model) {
    const print = await prisma.card.findFirst({ where: { OR: [{ id }, { code: codeCandidate }] }, orderBy: { isPrimaryPrint: "desc" }, select: { cardModelId: true } });
    if (print?.cardModelId) {
      model = await prisma.cardModel.findUnique({
        where: { id: print.cardModelId },
        include: { prints: { where: { isActive: true }, include: { set: true }, orderBy: [{ isPrimaryPrint: "desc" }, { createdAt: "asc" }] }, rulings: { where: { isActive: true } } },
      });
    }
  }

  if (!model) return res.status(404).json({ error: "Carta não encontrada." });

  // Presença competitiva: em quantos decks públicos essa carta (qualquer impressão dela)
  // aparece. Não depende de torneio, só do corpus de decks com visibility=PUBLIC.
  const printIds = model.prints.map((print) => print.id);
  const publicDeckCount = printIds.length
    ? await prisma.deck.count({ where: { visibility: "PUBLIC", items: { some: { cardId: { in: printIds }, section: { notIn: NON_STATS_SECTIONS } } } } })
    : 0;

  const selectedPrint = (requestedPrintId && model.prints.find((p) => p.id === requestedPrintId)) || model.prints[0];
  const { prints, rulings, ...modelFields } = model;
  res.json({ ...modelFields, ...selectedPrint, id: model.id, printId: selectedPrint?.id ?? null, prints, rulings: dedupeRulings(rulings), publicDeckCount });
});

// Estatísticas competitivas por CardModel -- agrega os dois "informes" que o site
// conhece (Tournament/TournamentEntry, retroativo, e HostedEvent/HostedEventParticipant
// já finalizado) através de DeckSnapshotItem, que é o único ponto em comum entre eles
// (ambos travam a decklist real numa DeckSnapshot no momento do resultado). Gated por
// amostra mínima: cartas sem uso real relevante voltam hasEnoughData=false e o
// frontend simplesmente não mostra a seção, pra não passar segurança falsa numa
// amostra de 1 partida (ver pedido do usuário: "validável, confiável e útil").
const CARD_STATS_MIN_MATCHES = 8;
const CARD_STATS_MIN_DECKS = 3;

app.get("/api/cards/:id/stats", async (req, res) => {
  setPublicCache(res, 60, 300);
  const id = String(req.params.id);
  const codeCandidate = id.trim().toUpperCase();

  let model = await prisma.cardModel.findFirst({ where: { OR: [{ id }, { code: codeCandidate }] }, select: { id: true } });
  if (!model) {
    const print = await prisma.card.findFirst({ where: { OR: [{ id }, { code: codeCandidate }] }, orderBy: { isPrimaryPrint: "desc" }, select: { cardModelId: true } });
    if (print?.cardModelId) model = await prisma.cardModel.findUnique({ where: { id: print.cardModelId }, select: { id: true } });
  }
  if (!model) return res.status(404).json({ error: "Carta não encontrada." });

  const prints = await prisma.card.findMany({ where: { cardModelId: model.id }, select: { id: true } });
  const printIds = prints.map((print) => print.id);

  const emptyStats = { cardModelId: model.id, hasEnoughData: false, deckAppearances: 0, totalDecks: 0, usageRate: null as number | null, wins: 0, losses: 0, draws: 0, totalMatches: 0, winRate: null as number | null, byOpponent: [] as OpponentArchetypeRow[], byOpponentMatches: 0 };
  if (!printIds.length) return res.json(emptyStats);

  // Snapshots (de qualquer um dos dois sistemas) que realmente incluem essa carta em
  // alguma cópia jogável -- fora token de referência, mesmo critério do publicDeckCount acima.
  const snapshotsWithCard = await prisma.deckSnapshotItem.findMany({
    where: { cardId: { in: printIds }, section: { notIn: NON_STATS_SECTIONS } },
    select: { deckSnapshotId: true },
    distinct: ["deckSnapshotId"],
  });
  const snapshotIdsWithCard = snapshotsWithCard.map((item) => item.deckSnapshotId);

  let wins = 0, losses = 0, draws = 0, deckAppearances = 0;
  const opponentMatches: OpponentMatch[] = [];

  if (snapshotIdsWithCard.length) {
    const reportEntries = await prisma.tournamentEntry.findMany({
      where: { deckSnapshotId: { in: snapshotIdsWithCard } },
      select: { wins: true, losses: true, draws: true },
    });
    for (const entry of reportEntries) {
      deckAppearances += 1;
      wins += entry.wins ?? 0;
      losses += entry.losses ?? 0;
      draws += entry.draws ?? 0;
    }

    // Eventos "ao vivo" só entram na conta quando já finalizados -- mesma regra usada
    // em GET /api/hosted-events/public, pra não misturar resultado parcial/em andamento.
    const hostedParticipants = await prisma.hostedEventParticipant.findMany({
      where: { deckSnapshotId: { in: snapshotIdsWithCard }, event: { status: HostedEventStatus.COMPLETED } },
      select: {
        matchesAsA: { select: { result: true, participantB: { select: { archetype: true } } } },
        matchesAsB: { select: { result: true, participantA: { select: { archetype: true } } } },
      },
    });
    for (const participant of hostedParticipants) {
      deckAppearances += 1;
      opponentMatches.push(...opponentMatchesOf(participant));
      for (const m of participant.matchesAsA) {
        if (m.result === HostedEventMatchResult.PLAYER_A_WIN || m.result === HostedEventMatchResult.BYE) wins += 1;
        else if (m.result === HostedEventMatchResult.PLAYER_B_WIN) losses += 1;
        else if (m.result === HostedEventMatchResult.DRAW) draws += 1;
      }
      for (const m of participant.matchesAsB) {
        if (m.result === HostedEventMatchResult.PLAYER_B_WIN) wins += 1;
        else if (m.result === HostedEventMatchResult.PLAYER_A_WIN) losses += 1;
        else if (m.result === HostedEventMatchResult.DRAW) draws += 1;
      }
    }
  }

  // Denominador da taxa de uso: todo deck já congelado num resultado real (report OU
  // evento finalizado), tenha ou não essa carta -- não é "todo deck público do site".
  const totalDecks = await prisma.deckSnapshot.count({
    where: { OR: [{ tournamentEntries: { some: {} } }, { hostedEventParticipants: { some: { event: { status: HostedEventStatus.COMPLETED } } } }] },
  });

  const totalMatches = wins + losses + draws;
  const hasEnoughData = totalMatches >= CARD_STATS_MIN_MATCHES || deckAppearances >= CARD_STATS_MIN_DECKS;

  res.json({
    cardModelId: model.id,
    hasEnoughData,
    deckAppearances,
    totalDecks,
    usageRate: totalDecks > 0 ? Number(((deckAppearances / totalDecks) * 100).toFixed(1)) : null,
    wins,
    losses,
    draws,
    totalMatches,
    winRate: totalMatches > 0 ? Number(((wins / totalMatches) * 100).toFixed(1)) : null,
    // por arquétipo do adversário: só eventos rodados no site (server/cardMatchupStats.ts)
    byOpponent: tallyByOpponentArchetype(opponentMatches),
    byOpponentMatches: opponentMatches.length,
  });
});

// Metagame público sourced SOMENTE de decks travados em resultado real (TournamentEntry
// ou HostedEventParticipant já finalizado) via DeckSnapshot -- nunca de Deck/DeckItem
// público, que pode ser editado ou apagado livremente pelo dono a qualquer momento (ver
// pedido do usuário: "decks públicos... não são considerados", metagame vem só das
// versões travadas no momento do registro em evento). seasonId aceita "current"
// (default -- usa a Season com isCurrent=true), "all" (ignora o filtro, mistura tudo
// incluindo legado) ou um id específico (permite consultar uma season legada isolada,
// depois que ela deixar de ser a atual). setId filtra pra só contar snapshots com pelo
// menos 1 carta daquela coleção; dentro desse recorte, topCards e colorDistribution
// focam nas cartas da coleção filtrada (pedido explícito: "cartas mais usadas daquela
// coleção" e "cores mais usadas"). colorCombos sempre reflete a identidade de cor do
// deck inteiro (não só da coleção filtrada), pra continuar fazendo sentido como
// "assinatura de arquétipo".
app.get("/api/stats/metagame", async (req, res) => {
  setPublicCache(res, 60, 300);
  const seasonParam = typeof req.query.seasonId === "string" ? req.query.seasonId : "current";
  const setId = typeof req.query.setId === "string" && req.query.setId ? req.query.setId : undefined;
  const color = typeof req.query.color === "string" && req.query.color ? req.query.color : undefined;
  const trait = typeof req.query.trait === "string" && req.query.trait ? req.query.trait : undefined;
  const series = typeof req.query.series === "string" && req.query.series ? canonicalSeriesName(req.query.series) : undefined;
  const startDate = typeof req.query.startDate === "string" && req.query.startDate ? new Date(req.query.startDate) : undefined;
  const endDate = typeof req.query.endDate === "string" && req.query.endDate ? new Date(req.query.endDate) : undefined;

  const resolved = await resolveSeasonFilter(seasonParam);
  if (!resolved) return res.status(404).json({ error: "Temporada não encontrada." });
  const { seasonId, season } = resolved;

  const source = parseMetagameSource(req.query.source);
  const stats = await getMetagameStats(prisma, { seasonId, setId, color, trait, series, startDate, endDate, source });
  res.json({ season, source, ...stats });
});

// Resolve o parâmetro seasonId da mesma forma que /api/stats/metagame ("current" ->
// Season.isCurrent, "all" -> null/sem filtro, ou o id/code de uma season específica) --
// centralizado aqui pra Power Rankings e Matriz de Confrontos usarem o mesmo critério.
async function resolveSeasonFilter(seasonParam: string): Promise<{ seasonId: string | null; season: { id: string; code: string; name: string } | null } | null> {
  if (seasonParam === "all") return { seasonId: null, season: null };
  if (seasonParam === "current") {
    const current = (await prisma.season.findFirst({ where: { isCurrent: true } })) ||
      (await prisma.season.findFirst({ where: { code: LATEST_SEASON } }));
    return { seasonId: current?.id ?? null, season: current ? { id: current.id, code: current.code, name: current.name } : null };
  }
  // um código pede aquela temporada mesmo depois de ela deixar de ser a atual (GD05.5/GD05_COMBINED contam como GD05)
  const found = (await prisma.season.findUnique({ where: { id: seasonParam } })) ||
    (await prisma.season.findFirst({ where: { code: normalizeSeasonCode(seasonParam) ?? seasonParam } }));
  if (!found) return null;
  return { seasonId: found.id, season: { id: found.id, code: found.code, name: found.name } };
}

// Fase 2 (Power Rankings semanal, ver PLANO_METAGAME_TORNEIOS_TELEMETRIA.md §2.3 e §5) --
// fonte é sempre TournamentEntry.archetype (declarado em resultado real de torneio
// reportado), nunca deck público.
app.get("/api/stats/power-rankings", async (req, res) => {
  setPublicCache(res, 60, 300);
  const seasonParam = typeof req.query.seasonId === "string" ? req.query.seasonId : "current";
  const setId = typeof req.query.setId === "string" && req.query.setId ? req.query.setId : undefined;
  const tier = typeof req.query.tier === "string" && req.query.tier ? req.query.tier : undefined;
  const startDate = typeof req.query.startDate === "string" && req.query.startDate ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === "string" && req.query.endDate ? req.query.endDate : undefined;
  const resolved = await resolveSeasonFilter(seasonParam);
  if (!resolved) return res.status(404).json({ error: "Temporada não encontrada." });
  const result = await getPowerRankingsWithProvenance(prisma, {
    seasonId: resolved.seasonId,
    setId,
    tier,
    startDate,
    endDate,
  });
  res.json({
    season: resolved.season,
    setId: setId ?? null,
    tier: tier ?? null,
    startDate: startDate ?? null,
    endDate: endDate ?? null,
    rankings: result.rankings,
    provenance: result.provenance,
  });
});

// Fase 3 (Evolução Temporal Semanal dos Arquétipos e Sinalização de Amostra)
app.get("/api/stats/weekly-trends", async (req, res) => {
  setPublicCache(res, 60, 300);
  const seasonParam = typeof req.query.seasonId === "string" ? req.query.seasonId : "current";
  const tier = typeof req.query.tier === "string" && req.query.tier ? req.query.tier : undefined;
  const startDate = typeof req.query.startDate === "string" && req.query.startDate ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === "string" && req.query.endDate ? req.query.endDate : undefined;
  const resolved = await resolveSeasonFilter(seasonParam);
  if (!resolved) return res.status(404).json({ error: "Temporada não encontrada." });
  const result = await getWeeklyTrends(prisma, {
    seasonId: resolved.seasonId,
    tier,
    startDate,
    endDate,
  });
  res.json({
    season: resolved.season,
    ...result,
  });
});

// Fase 3 (Matriz de Confrontos, SCAFFOLD -- ver §2.4). Sem UI de lançamento de
// arquétipo/iniciativa por partida ainda, então normalmente devolve hasData=false.
app.get("/api/stats/matchup-matrix", async (req, res) => {
  setPublicCache(res, 60, 300);
  const seasonParam = typeof req.query.seasonId === "string" ? req.query.seasonId : "current";
  const windowParam = typeof req.query.window === "string" ? req.query.window : "all";
  const resolved = await resolveSeasonFilter(seasonParam);
  if (!resolved) return res.status(404).json({ error: "Temporada não encontrada." });
  let sinceDate: Date | null = null;
  if (windowParam === "30d") sinceDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  else if (windowParam === "90d") sinceDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const matrix = await getMatchupMatrix(prisma, { seasonId: resolved.seasonId, sinceDate });
  res.json({ season: resolved.season, window: windowParam, ...matrix });
});

// Fase 2 (Stats por temporada/formato GD01..GD05 e núcleo do arquétipo, ver prompt A6 §2)
app.get("/api/stats/formats", (_req, res) => {
  setPublicCache(res, 300, 1800);
  const formats = getAvailableFormats();
  res.json(formats);
});

app.get("/api/stats/formats/evolution", (_req, res) => {
  setPublicCache(res, 300, 1800);
  const evolution = getFormatsEvolution();
  res.json(evolution);
});

app.get("/api/stats/formats/:format", async (req, res) => {
  setPublicCache(res, 300, 1800);
  const format = decodeURIComponent(String(req.params.format));
  const color = typeof req.query.color === "string" ? req.query.color : undefined;
  const minLists = typeof req.query.minLists === "string" ? Number(req.query.minLists) : undefined;
  const result = await getFormatMetaBreakdown(prisma, format, { color, minLists });
  if (!result) return res.status(404).json({ error: `Formato ${format} não encontrado.` });
  res.json(result);
});

// Terminal 3 (docs/54 §8.3, "Zero Local Intelligence") -- Painel de Metagame Regional
// Geográfico. País -> Estado -> Cidade -> Loja Parceira, derivado a partir dos mesmos
// resultados reais (TournamentEntry/HostedEventParticipant) que alimentam os demais
// endpoints de metagame, nunca de deck público. Público (mesmo padrão de /api/stats/*).
app.get("/api/metagame/regional", async (req, res) => {
  setPublicCache(res, 60, 300);
  const seasonParam = typeof req.query.seasonId === "string" ? req.query.seasonId : "current";
  const setId = typeof req.query.setId === "string" && req.query.setId ? req.query.setId : undefined;
  const stateUf = typeof req.query.state === "string" && req.query.state ? req.query.state.toUpperCase() : undefined;
  const city = typeof req.query.city === "string" && req.query.city ? req.query.city : undefined;
  const store = typeof req.query.store === "string" && req.query.store ? req.query.store : undefined;
  const resolved = await resolveSeasonFilter(seasonParam);
  if (!resolved) return res.status(404).json({ error: "Temporada não encontrada." });
  const regional = await getRegionalMetagame(prisma, { seasonId: resolved.seasonId, setId, stateUf, city, store });
  res.json({ season: resolved.season, setId: setId ?? null, ...regional });
});

app.post("/api/cards", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const payload = req.body as CardInput;
  await upsertCards([payload], new Map<string, string>(), payload.setId || undefined);
  const card = payload.externalId
    ? await prisma.card.findUnique({ where: { externalId: payload.externalId }, include: { set: true, rulings: true } })
    : await prisma.card.findFirst({ where: { code: payload.code, setId: payload.setId || null }, include: { set: true, rulings: true }, orderBy: { updatedAt: "desc" } });
  res.status(201).json(card);
});

app.put("/api/cards/:id", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const id = String(req.params.id);
  // :id pode ser um CardModel (edição feita a partir da listagem pública/admin, que lista
  // por carta) ou uma impressão específica (uso interno futuro) — detecta e trata cada uma.
  const model = await prisma.cardModel.findUnique({ where: { id } });
  if (model) {
    const body = req.body as Record<string, unknown>;
    const modelData = Object.fromEntries(MODEL_FIELDS_FROM_CARD.map((field) => [field, body[field] ?? (model as any)[field]]));
    for (const field of ["series", "sourceTitle"]) if (typeof modelData[field] === "string") modelData[field] = canonicalSeriesName(modelData[field]);
    // restrictedCopies/banGroupId são decisão editorial (curadoria de banimento), não campo
    // de identidade de jogo derivado da impressão — fica de fora do MODEL_FIELDS_FROM_CARD
    // de propósito, senão syncCardModelForCode apagaria isso a cada edição de impressão
    // (Card não tem essas colunas, então a sincronização gravaria undefined por cima).
    if ("restrictedCopies" in body) (modelData as any).restrictedCopies = body.restrictedCopies === "" || body.restrictedCopies == null ? null : Number(body.restrictedCopies);
    if ("banGroupId" in body) (modelData as any).banGroupId = body.banGroupId || null;
    const updated = await prisma.cardModel.update({ where: { id }, data: modelData as any });
    // Mantém a impressão primária com os mesmos campos de identidade — evita a impressão
    // "desatualizar" em relação ao modelo até a próxima sincronização.
    const { restrictedCopies: _rc, banGroupId: _bg, ...printSyncData } = modelData as any;
    await prisma.card.updateMany({ where: { cardModelId: id, isPrimaryPrint: true }, data: printSyncData });
    return res.json({ ...updated, isModel: true });
  }
  const existing = await prisma.card.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Carta não encontrada." });
  const payload = { ...req.body, code: req.body.code || existing.code, recordId: id, externalId: req.body.externalId ?? existing.externalId } as CardInput;
  await upsertCards([payload], new Map<string, string>(), payload.setId || undefined);
  const card = await prisma.card.findUnique({ where: { id }, include: { set: true, rulings: true } });
  res.json(card);
});

app.post("/api/cards/:modelId/prints", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const modelId = String(req.params.modelId);
  const model = await prisma.cardModel.findUnique({ where: { id: modelId } });
  if (!model) return res.status(404).json({ error: "Carta não encontrada." });
  const body = req.body as { rarity?: string; printLabel?: string; setId?: string; imageUrl?: string; thumbUrl?: string; imageSmallUrl?: string; imageMediumUrl?: string; imageLargeUrl?: string; imageSourceUrl?: string; officialUrl?: string; isPrimaryPrint?: boolean; externalId?: string };
  const modelData = Object.fromEntries(MODEL_FIELDS_FROM_CARD.map((field) => [field, (model as any)[field]]));
  if (body.isPrimaryPrint) await prisma.card.updateMany({ where: { cardModelId: modelId }, data: { isPrimaryPrint: false } });
  const print = await prisma.card.create({
    data: {
      ...modelData,
      code: model.code,
      cardModelId: modelId,
      rarity: body.rarity || null,
      printLabel: body.printLabel || null,
      setId: body.setId || null,
      imageUrl: body.imageUrl || null,
      thumbUrl: body.thumbUrl || null,
      imageSmallUrl: body.imageSmallUrl || null,
      imageMediumUrl: body.imageMediumUrl || null,
      imageLargeUrl: body.imageLargeUrl || null,
      imageSourceUrl: body.imageSourceUrl || null,
      officialUrl: body.officialUrl || null,
      externalId: body.externalId || null,
      isPrimaryPrint: Boolean(body.isPrimaryPrint),
    } as any,
    include: { set: true },
  });
  res.status(201).json(print);
});

app.put("/api/cards/prints/:printId", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const printId = String(req.params.printId);
  const existing = await prisma.card.findUnique({ where: { id: printId } });
  if (!existing) return res.status(404).json({ error: "Impressão não encontrada." });
  const body = req.body as { rarity?: string; printLabel?: string; setId?: string | null; imageUrl?: string; thumbUrl?: string; imageSmallUrl?: string; imageMediumUrl?: string; imageLargeUrl?: string; imageSourceUrl?: string; officialUrl?: string; isPrimaryPrint?: boolean; legalityStatus?: string; quantityInProduct?: number | null };
  if (body.isPrimaryPrint && existing.cardModelId) {
    await prisma.card.updateMany({ where: { cardModelId: existing.cardModelId }, data: { isPrimaryPrint: false } });
  }
  const print = await prisma.card.update({
    where: { id: printId },
    data: {
      rarity: body.rarity ?? existing.rarity,
      printLabel: body.printLabel ?? existing.printLabel,
      setId: body.setId === undefined ? existing.setId : body.setId,
      imageUrl: body.imageUrl ?? existing.imageUrl,
      thumbUrl: body.thumbUrl ?? existing.thumbUrl,
      imageSmallUrl: body.imageSmallUrl ?? existing.imageSmallUrl,
      imageMediumUrl: body.imageMediumUrl ?? existing.imageMediumUrl,
      imageLargeUrl: body.imageLargeUrl ?? existing.imageLargeUrl,
      imageSourceUrl: body.imageSourceUrl ?? existing.imageSourceUrl,
      officialUrl: body.officialUrl ?? existing.officialUrl,
      legalityStatus: body.legalityStatus ?? existing.legalityStatus,
      isPrimaryPrint: body.isPrimaryPrint ?? existing.isPrimaryPrint,
      quantityInProduct: body.quantityInProduct === undefined ? existing.quantityInProduct : body.quantityInProduct,
    },
    include: { set: true },
  });
  res.json(print);
});

app.delete("/api/cards/prints/:printId", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const printId = String(req.params.printId);
  const existing = await prisma.card.findUnique({ where: { id: printId } });
  if (!existing) return res.status(404).json({ error: "Impressão não encontrada." });
  if (existing.cardModelId) {
    const siblingCount = await prisma.card.count({ where: { cardModelId: existing.cardModelId, isActive: true } });
    if (siblingCount <= 1) return res.status(400).json({ error: "Essa é a única impressão desta carta — exclua a carta inteira em vez de só a impressão." });
  }
  await prisma.card.update({ where: { id: printId }, data: { isActive: false, deletedAt: new Date() } });
  if (existing.isPrimaryPrint && existing.cardModelId) {
    // Precisa de uma nova impressão primária — reaproveita a mesma heurística da sincronização.
    const remaining = await prisma.card.findMany({ where: { cardModelId: existing.cardModelId, isActive: true } });
    if (remaining.length) {
      const next = pickRepresentativePrint(remaining);
      await prisma.card.update({ where: { id: next.id }, data: { isPrimaryPrint: true } });
    }
  }
  res.status(204).send();
});

app.delete("/api/cards/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  const model = await prisma.cardModel.findUnique({ where: { id } });
  if (model) {
    await prisma.cardModel.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    await prisma.card.updateMany({ where: { cardModelId: id }, data: { isActive: false, deletedAt: new Date() } });
    return res.status(204).send();
  }
  await prisma.card.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
  res.status(204).send();
});

app.post("/api/cards/upload-image", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), upload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Arquivo não enviado." });
    const saved = await saveUploadedCardImage(req.file, {
      cardCode: req.body?.cardCode ? String(req.body.cardCode) : undefined,
      artId: req.body?.artId ? String(req.body.artId) : undefined,
      label: req.body?.label ? String(req.body.label) : undefined,
    });
    res.status(201).json({
      imageUrl: saved.imageUrl,
      publicUrl: saved.publicUrl,
      imageSourceUrl: saved.storageDriver === "local" ? "local_upload" : "supabase_storage",
      storageDriver: saved.storageDriver,
      storageBucket: saved.storageBucket,
      storageKey: saved.storageKey,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Erro ao armazenar imagem." });
  }
});

app.post("/api/uploads/image", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), upload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Arquivo não enviado." });
    const entityRaw = String(req.body?.entity || "cards");
    const entity = ["cards", "collections", "media", "decks"].includes(entityRaw) ? entityRaw as "cards" | "collections" | "media" | "decks" | "avatars" : "cards";
    const saved = await saveUploadedCardImage(req.file, {
      entity,
      cardCode: req.body?.referenceCode ? String(req.body.referenceCode) : undefined,
      artId: req.body?.assetId ? String(req.body.assetId) : undefined,
      label: req.body?.label ? String(req.body.label) : undefined,
    });
    res.status(201).json({ imageUrl: saved.imageUrl, publicUrl: saved.publicUrl, imageSourceUrl: saved.storageDriver === "local" ? "local_upload" : "supabase_storage", storageDriver: saved.storageDriver, storageBucket: saved.storageBucket, storageKey: saved.storageKey, originalName: req.file.originalname, mimeType: req.file.mimetype, size: req.file.size });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Erro ao armazenar imagem." });
  }
});

app.post("/api/import/cards", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const payload = req.body as { cards?: CardInput[]; set?: SetInput };
  if (!payload.cards?.length) return res.status(400).json({ error: "Nenhuma carta enviada para importar." });

  let setId: string | undefined;
  let setMap = new Map<string, string>();
  if (payload.set) {
    setMap = await upsertSets([payload.set]);
    setId = setMap.get(payload.set.code);
  }

  await upsertCards(payload.cards, setMap, setId);
  res.json({ imported: payload.cards.length, setId: setId ?? null });
});

app.post("/api/import/rulings", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const payload = req.body as { rulings?: RulingImportInput[] };
  if (!payload.rulings?.length) return res.status(400).json({ error: "Nenhuma ruling enviada para importar." });
  await upsertRulings(payload.rulings);
  invalidateRulesIndex();
  res.json({ imported: payload.rulings.length });
});

app.post("/api/import/catalog", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const payload = req.body as {
    clearExisting?: boolean;
    sets?: SetInput[];
    cards?: CardInput[];
    rulings?: RulingImportInput[];
    tournaments?: TournamentImportInput[];
    images?: ImageManifestInput[];
  };

  if (payload.clearExisting) {
    await prisma.$transaction([
      prisma.tournamentEntry.deleteMany(),
      prisma.deckItem.deleteMany(),
      prisma.deck.deleteMany(),
      prisma.cardBinderItem.deleteMany(),
      prisma.cardBinder.deleteMany(),
      prisma.ruling.deleteMany(),
      prisma.card.deleteMany(),
      prisma.cardSet.deleteMany(),
      prisma.tournament.deleteMany(),
    ]);
  }

  const setMap = payload.sets?.length ? await upsertSets(payload.sets) : new Map<string, string>();
  if (payload.cards?.length) await upsertCards(payload.cards, setMap);
  if (payload.rulings?.length) await upsertRulings(payload.rulings);
  if (payload.tournaments?.length) await upsertTournaments(payload.tournaments);
  if (payload.images?.length) await applyImageManifest(payload.images);

  res.json({
    imported: {
      sets: payload.sets?.length ?? 0,
      cards: payload.cards?.length ?? 0,
      rulings: payload.rulings?.length ?? 0,
      tournaments: payload.tournaments?.length ?? 0,
      images: payload.images?.length ?? 0,
    },
    clearedExisting: Boolean(payload.clearExisting),
  });
});

app.post("/api/import/images-manifest", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const payload = req.body as { items?: ImageManifestInput[] };
  if (!payload.items?.length) return res.status(400).json({ error: "Nenhuma imagem enviada para aplicar." });
  await applyImageManifest(payload.items);
  res.json({ imported: payload.items.length });
});

app.get("/api/rulings", async (req, res) => {
  setPublicCache(res, 20, 90);
  const q = normalizeQueryValue(req.query.q);
  const sourceType = normalizeQueryValue(req.query.sourceType);
  const relatedKeyword = normalizeQueryValue(req.query.relatedKeyword);
  const title = normalizeQueryValue(req.query.title);
  const sort = normalizeQueryValue(req.query.sort) || "updated_desc";

  const rulings = await prisma.ruling.findMany({
    where: {
      AND: [
        { isActive: true },
        q
          ? {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { questionPt: { contains: q, mode: "insensitive" } },
                { answerPt: { contains: q, mode: "insensitive" } },
                { questionEn: { contains: q, mode: "insensitive" } },
                { answerEn: { contains: q, mode: "insensitive" } },
              ],
            }
          : {},
        sourceType ? { sourceType: { equals: sourceType as any } } : {},
        relatedKeyword ? { relatedKeyword: { contains: relatedKeyword, mode: "insensitive" } } : {},
        title ? { title: { equals: title } } : {},
      ],
    },
    include: { card: true, cardModel: true },
    orderBy: sort === "title_asc" ? [{ title: "asc" }] : [{ updatedAt: "desc" }],
  });
  res.json(rulings.map(withRulingCard));
});

app.get("/api/rulings/filters", async (_req, res) => {
  setPublicCache(res, 60, 300);
  const [sourceRows, keywordRows, titleRows, phaseRows] = await Promise.all([
    prisma.ruling.findMany({ select: { sourceType: true }, distinct: ["sourceType"], orderBy: { sourceType: "asc" } }),
    prisma.ruling.findMany({ select: { relatedKeyword: true }, distinct: ["relatedKeyword"], where: { relatedKeyword: { not: null } }, orderBy: { relatedKeyword: "asc" } }),
    prisma.ruling.findMany({ select: { title: true }, distinct: ["title"], where: { isActive: true }, orderBy: { title: "asc" } }),
    prisma.ruling.findMany({ select: { relatedPhase: true }, distinct: ["relatedPhase"], where: { relatedPhase: { not: null } }, orderBy: { relatedPhase: "asc" } }),
  ]);
  res.json({
    sourceTypes: sourceRows.map((item) => item.sourceType),
    relatedKeywords: keywordRows.map((item) => item.relatedKeyword).filter(Boolean),
    titles: titleRows.map((item) => item.title).filter(Boolean),
    relatedPhases: phaseRows.map((item) => item.relatedPhase).filter(Boolean),
  });
});

app.get("/api/rulings/:id", async (req, res) => {
  setPublicCache(res, 30, 120);
  const id = String(req.params.id);
  const ruling = await prisma.ruling.findUnique({ where: { id }, include: { card: { include: { set: true } }, cardModel: true } });
  if (!ruling) return res.status(404).json({ error: "Ruling não encontrada." });
  res.json(withRulingCard(ruling));
});

app.post("/api/rulings", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  // `cardId` do pedido é o id da listagem de cartas (CardModel), de uma impressão ou o código: server/rulingCardLink.ts
  const body = (req.body ?? {}) as Record<string, unknown>;
  const fields = rulingFields(body);
  if (!fields.title || !fields.sourceType) return res.status(400).json({ error: "Informe o título e o tipo da regra." });
  const link = await resolveRulingCard(prisma, body.cardId as string | null | undefined);
  if (!link) return res.status(400).json({ error: "A carta vinculada não foi encontrada." });
  const ruling = await prisma.ruling.create({ data: { ...fields, ...link } as Prisma.RulingUncheckedCreateInput });
  invalidateRulesIndex();
  res.status(201).json(ruling);
});

app.put("/api/rulings/:id", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const id = String(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const fields = rulingFields(body);
  if (fields.title === "") return res.status(400).json({ error: "Informe o título da regra." });
  // sem `cardId` no pedido, o vínculo fica como está; vazio desfaz o vínculo
  const link = body.cardId === undefined ? {} : await resolveRulingCard(prisma, body.cardId as string | null);
  if (!link) return res.status(400).json({ error: "A carta vinculada não foi encontrada." });
  const ruling = await prisma.ruling.update({ where: { id }, data: { ...fields, ...link } as Prisma.RulingUncheckedUpdateInput });
  invalidateRulesIndex();
  res.json(ruling);
});

app.delete("/api/rulings/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  await prisma.ruling.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
  invalidateRulesIndex();
  res.status(204).send();
});

// Fase B: congela a decklist de um Deck vivo numa DeckSnapshot (cópia imutável) --
// chamado sempre que um deckId é vinculado a um resultado histórico (TournamentEntry)
// ou travado num evento do Hoster (HostedEventParticipant), pra que editar/apagar o
// Deck original depois não afete a lista que já foi exibida como "a decklist usada".
async function createDeckSnapshot(deckId: string) {
  const deck = await prisma.deck.findUnique({ where: { id: deckId }, include: { items: { include: { card: true } } } });
  if (!deck) return null;
  const compactLines = deck.items
    .filter((item) => item.card?.code && item.quantity > 0)
    .map((item) => `${item.quantity}x ${item.card.code}`);
  const snapshot = await prisma.deckSnapshot.create({
    data: {
      sourceDeckId: deck.id,
      sourceUserId: deck.userId,
      name: deck.name,
      format: deck.format,
      compactListJson: { lines: compactLines },
      items: {
        create: deck.items.map((item) => ({ cardId: item.cardId, quantity: item.quantity, section: item.section })),
      },
    },
  });
  return snapshot.id;
}

// Entry inclui user (conta cadastrada, se vinculada) e deck (só o essencial pra link
// público -- não o decklist inteiro) -- alimenta a fase 1 do hub de eventos: exibir
// quem tem conta no site e qual deck foi usado, sem vazar dado sensível de usuário.
// Fase B: deckSnapshot traz a decklist congelada no momento em que o deckId foi
// vinculado, pra sobreviver a uma edição/exclusão do Deck original.
const tournamentEntryInclude = {
  seasonRef: true,
  entries: {
    include: {
      user: { select: { id: true, username: true, displayName: true } },
      deck: { select: { id: true, name: true, shareId: true } },
      deckSnapshot: { include: { items: { include: { card: true } } } },
    },
  },
} as const;

// Veda System: resultados de torneio paginados para as páginas (contrato em src/lib/veda/types.ts) e disparo do
// workflow "Dados do site".
registerVedaRoutes(app, prisma, [authRequired, roleRequired([UserRole.ADMIN])]);
registerAdminDashboardRoutes(app, prisma, authRequired, roleRequired);
registerSocialRoutes(app, prisma, authRequired, authOptional);
registerArticleSocialRoutes(app, prisma, authRequired, authOptional);
registerArticleAdminRoutes(app, prisma, authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]));

// Lista de torneios sem as listas de cartas: com ~1.500 torneios / 21 mil participações / 105 mil itens, o include
// completo passava de 2 GB de heap e derrubava a API (quedas de 2026-10-17/18). Público recebe no máximo 200, em poucos
// valores de limite; a lista completa fica para o painel. Cada variante tem uma única consulta em voo e dura alguns minutos.
const tournamentSummaryInclude = {
  seasonRef: true,
  entries: {
    include: {
      user: { select: { id: true, username: true, displayName: true } },
      deck: { select: { id: true, name: true, shareId: true } },
      deckSnapshot: { select: { id: true, name: true, format: true } },
    },
  },
} as const;
const TOURNAMENTS_LIST_CACHE_MS = 5 * 60_000;
const tournamentsListCache = new Map<number | "all", { at: number; data: Promise<unknown[]> }>();
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && /^\/api\/(tournaments|seasons|admin|import)/.test(req.path)) {
    res.once("finish", () => { if (res.statusCode < 400) tournamentsListCache.clear(); });
  }
  next();
});

app.get("/api/tournaments", authOptional, async (req: RequestWithUser, res) => {
  const isStaff = req.user?.role === UserRole.ADMIN || req.user?.role === UserRole.EDITOR;
  const limit = tournamentListLimit(req.query.limit, isStaff);
  if (limit === null) setPrivateCache(res, 10, 30);
  else setPublicCache(res, 60, 300);
  const cacheKey = limit ?? "all";
  const cached = tournamentsListCache.get(cacheKey);
  if (cached && Date.now() - cached.at < TOURNAMENTS_LIST_CACHE_MS) return res.json(await cached.data);
  const data = prisma.tournament.findMany({
    where: { isActive: true },
    include: tournamentSummaryInclude,
    orderBy: [{ dateStart: "desc" }],
    ...(limit ? { take: limit } : {}),
  }) as Promise<unknown[]>;
  tournamentsListCache.set(cacheKey, { at: Date.now(), data });
  try {
    res.json(await data);
  } catch (err) {
    tournamentsListCache.delete(cacheKey);
    throw err;
  }
});

app.get("/api/tournaments/:id", async (req, res) => {
  setPublicCache(res, 20, 90);
  const id = String(req.params.id);
  const event = await prisma.tournament.findUnique({ where: { id }, include: tournamentEntryInclude });
  if (!event) return res.status(404).json({ error: "Evento não encontrado." });
  res.json(event);
});

app.post("/api/tournaments", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const parsed = tournamentCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Dados do evento inválidos." });
  const event = await prisma.tournament.create({ data: parsed.data });
  queueDiscordTournamentAnnouncement(event.id);
  res.status(201).json(event);
});

app.put("/api/tournaments/:id", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const id = String(req.params.id);
  const parsed = tournamentUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Dados do evento inválidos." });
  const event = await prisma.tournament.update({ where: { id }, data: parsed.data });
  res.json(event);
});

app.delete("/api/tournaments/:id", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const id = String(req.params.id);
  await prisma.tournament.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
  res.status(204).send();
});

app.post("/api/tournaments/:id/entries", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const tournamentId = String(req.params.id);
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return res.status(404).json({ error: "Evento não encontrado." });
  const body = req.body as { playerName?: string; placement?: number | null; wins?: number | null; losses?: number | null; draws?: number | null; archetype?: string | null; deckId?: string | null; userId?: string | null };
  if (!body.playerName?.trim()) return res.status(400).json({ error: "Nome do jogador é obrigatório." });
  const deckId = body.deckId || null;
  // Fase B: se um deckId foi informado, congela a decklist agora -- garante que o
  // resultado histórico continue mostrando a lista usada mesmo se o deck for
  // editado/apagado depois.
  const deckSnapshotId = deckId ? await createDeckSnapshot(deckId) : null;
  const entry = await prisma.tournamentEntry.create({
    data: {
      tournamentId,
      playerName: body.playerName.trim(),
      placement: body.placement ?? null,
      wins: body.wins ?? null,
      losses: body.losses ?? null,
      draws: body.draws ?? null,
      archetype: body.archetype?.trim() || null,
      deckId,
      userId: body.userId || null,
      deckSnapshotId,
    },
  });
  res.status(201).json(entry);
});

app.put("/api/tournaments/:id/entries/:entryId", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req: RequestWithUser, res) => {
  const { id: tournamentId, entryId } = req.params as { id: string; entryId: string };
  const existing = await prisma.tournamentEntry.findFirst({ where: { id: entryId, tournamentId } });
  if (!existing) return res.status(404).json({ error: "Participante não encontrado." });
  const body = req.body as { playerName?: string; placement?: number | null; wins?: number | null; losses?: number | null; draws?: number | null; archetype?: string | null; deckId?: string | null; userId?: string | null };
  const nextDeckId = body.deckId === undefined ? existing.deckId : (body.deckId || null);
  const deckChanged = nextDeckId !== existing.deckId;
  // Fase B: só gera uma nova snapshot quando o deckId muda de fato -- evita recongelar
  // a decklist a cada edição de campo que não mexe no deck vinculado.
  const deckSnapshotId = deckChanged
    ? (nextDeckId ? await createDeckSnapshot(nextDeckId) : null)
    : existing.deckSnapshotId;
  // Fase D (pedido do usuário: "garantir que os decks utilizados em eventos jamais
  // sejam modificados, para manter log"): TournamentEntry não trava de forma rígida
  // como HostedEventParticipant (admin pode corrigir vínculo errado), mas toda troca
  // de deckId fica auditada -- a snapshot antiga nunca é apagada nem sobrescrita, só
  // deixa de ser a "atual" da entry, e o log abaixo preserva pra quem trocou e quando.
  const [entry] = await prisma.$transaction([
    prisma.tournamentEntry.update({
      where: { id: entryId },
      data: {
        playerName: body.playerName?.trim() || existing.playerName,
        placement: body.placement === undefined ? existing.placement : body.placement,
        wins: body.wins === undefined ? existing.wins : body.wins,
        losses: body.losses === undefined ? existing.losses : body.losses,
        draws: body.draws === undefined ? existing.draws : body.draws,
        archetype: body.archetype === undefined ? existing.archetype : (body.archetype?.trim() || null),
        deckId: nextDeckId,
        userId: body.userId === undefined ? existing.userId : (body.userId || null),
        deckSnapshotId,
      },
    }),
    ...(deckChanged
      ? [
          prisma.tournamentEntryDeckChangeLog.create({
            data: {
              tournamentEntryId: entryId,
              previousDeckId: existing.deckId,
              previousDeckSnapshotId: existing.deckSnapshotId,
              nextDeckId,
              nextDeckSnapshotId: deckSnapshotId,
              changedByUserId: req.user!.userId,
            },
          }),
        ]
      : []),
  ]);
  res.json(entry);
});

app.delete("/api/tournaments/:id/entries/:entryId", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const { id: tournamentId, entryId } = req.params as { id: string; entryId: string };
  const existing = await prisma.tournamentEntry.findFirst({ where: { id: entryId, tournamentId } });
  if (!existing) return res.status(404).json({ error: "Participante não encontrado." });
  // TournamentEntry não tem isActive/deletedAt no schema (ao contrário do resto do
  // projeto) — participante de torneio é registro de resultado histórico, não algo
  // com ciclo de vida próprio, então aqui é exclusão de verdade mesmo, não soft-delete.
  await prisma.tournamentEntry.delete({ where: { id: entryId } });
  res.status(204).send();
});

// Auditoria de troca de deck do TournamentEntry (ver comentário na rota PUT acima) --
// só admin/editor enxerga, não é exposta na leitura pública de torneios.
app.get("/api/tournaments/:id/entries/:entryId/deck-change-log", authRequired, roleRequired([UserRole.ADMIN, UserRole.EDITOR]), async (req, res) => {
  const { id: tournamentId, entryId } = req.params as { id: string; entryId: string };
  const existing = await prisma.tournamentEntry.findFirst({ where: { id: entryId, tournamentId } });
  if (!existing) return res.status(404).json({ error: "Participante não encontrado." });
  const logs = await prisma.tournamentEntryDeckChangeLog.findMany({
    where: { tournamentEntryId: entryId },
    include: { changedByUser: { select: { id: true, username: true, displayName: true } } },
    orderBy: [{ createdAt: "desc" }],
  });
  res.json(logs);
});

/* ---------------------------------------------------------------------------
 * Eventos ao vivo organizados por um Hoster (fase A) — diferente do Tournament
 * acima, que é um report retroativo cadastrado pelo admin. Aqui é o dono do
 * evento (isHoster=true ou ADMIN) quem cria/edita/cancela. Participantes, trava
 * de deck e rodadas/pontuação entram em fases seguintes deste recurso.
 * ------------------------------------------------------------------------- */

// Fase B: participante de um HostedEvent -- sempre um usuário cadastrado no site
// (diferente do TournamentEntry de report, que aceita jogador convidado sem conta).
// A trava de deck é definitiva: uma vez que deckLockedAt é preenchido, o endpoint de
// travar deck passa a recusar (409) qualquer nova tentativa pro mesmo participante --
// "uma vez escolhido o deck, não pode mais ser desfeito", conforme pedido.
const hostedEventParticipantInclude = {
  user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
  deck: { select: { id: true, name: true, shareId: true } },
  deckSnapshot: { include: { items: { include: { card: true } } } },
} satisfies Prisma.HostedEventParticipantInclude;

// Fase C: participante enxuto (só id + usuário) pra exibir num confronto -- os dados
// completos (deck/deckSnapshot) já vêm pela lista de participants do próprio evento,
// não precisa duplicar aqui.
const hostedEventMatchInclude = {
  participantA: { select: { id: true, user: { select: { id: true, username: true, displayName: true } } } },
  participantB: { select: { id: true, user: { select: { id: true, username: true, displayName: true } } } },
} satisfies Prisma.HostedEventMatchInclude;

const hostedEventRoundInclude = {
  matches: { include: hostedEventMatchInclude, orderBy: [{ tableNumber: "asc" }, { createdAt: "asc" }] },
} satisfies Prisma.HostedEventRoundInclude;

const hostedEventOwnerInclude = {
  hoster: { select: { id: true, username: true, displayName: true } },
  seasonRef: true,
  participants: { include: hostedEventParticipantInclude, orderBy: [{ createdAt: "asc" }] },
  rounds: { include: hostedEventRoundInclude, orderBy: [{ roundNumber: "asc" }] },
} satisfies Prisma.HostedEventInclude;

async function loadOwnedHostedEvent(req: RequestWithUser, res: Response, id: string) {
  const event = await prisma.hostedEvent.findFirst({ where: { id, isActive: true }, include: hostedEventOwnerInclude });
  if (!event) {
    res.status(404).json({ error: "Evento não encontrado." });
    return null;
  }
  if (event.hosterId !== req.user!.userId && req.user!.role !== UserRole.ADMIN) {
    res.status(403).json({ error: "Sem permissão sobre este evento." });
    return null;
  }
  return event;
}

app.get("/api/hosted-events/mine", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  setPrivateCache(res, 5, 20);
  const events = await prisma.hostedEvent.findMany({
    where: { hosterId: req.user!.userId, isActive: true },
    include: hostedEventOwnerInclude,
    orderBy: [{ dateStart: "desc" }],
  });
  res.json(events);
});

app.get("/api/hosted-events/admin", authRequired, roleRequired([UserRole.ADMIN]), async (_req, res) => {
  setPrivateCache(res, 5, 20);
  const events = await prisma.hostedEvent.findMany({ where: { isActive: true }, include: hostedEventOwnerInclude, orderBy: [{ dateStart: "desc" }] });
  res.json(events);
});

// Pública (sem auth) -- eventos "ao vivo" já finalizados, pra aparecer na tela pública
// de Eventos ao lado dos Tournament/TournamentEntry (report retroativo do admin). Até
// aqui o HostedEvent nunca tinha rota pública nenhuma: um evento rodado pelo Hoster via
// /organizador (participantes, rodadas, bye, status = COMPLETED) ficava invisível pra
// qualquer visitante, mesmo já encerrado -- só aparecia se o admin *também* cadastrasse
// um Tournament report separado pro mesmo evento. Precisa estar declarada ANTES de
// GET /api/hosted-events/:id (Express casa rota literal antes de :id só se vier primeiro
// no arquivo), senão "public" seria interpretado como um :id.
app.get("/api/hosted-events/public", async (_req, res) => {
  setPublicCache(res, 20, 90);
  const events = await prisma.hostedEvent.findMany({
    where: { isActive: true, status: HostedEventStatus.COMPLETED },
    select: {
      id: true, name: true, description: true, format: true, requireCurrentFormat: true, venueName: true, city: true, country: true,
      dateStart: true, dateEnd: true, status: true, seasonId: true, tier: true, vodUrls: true,
      hoster: { select: { id: true, username: true, displayName: true } },
      seasonRef: true,
    },
    orderBy: [{ dateStart: "desc" }],
  });
  const withStandings = await Promise.all(
    events.map(async (event) => ({ ...event, standings: await computeHostedEventStandings(event.id) }))
  );
  res.json(withStandings);
});

app.get("/api/hosted-events/:id", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  res.json(event);
});

app.post("/api/hosted-events", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const body = req.body as {
    name?: string; description?: string | null; format?: string; venueName?: string | null;
    city?: string | null; country?: string | null; dateStart?: string; dateEnd?: string | null;
    maxPlayers?: number | null; status?: HostedEventStatus; seasonId?: string | null;
    tier?: TournamentTier; vodUrls?: string[]; requireCurrentFormat?: boolean;
  };
  if (!body.name?.trim()) return res.status(400).json({ error: "Nome do evento é obrigatório." });
  if (!body.dateStart) return res.status(400).json({ error: "Data/hora de início é obrigatória." });
  const event = await prisma.hostedEvent.create({
    data: {
      hosterId: req.user!.userId,
      name: body.name.trim(),
      description: body.description?.trim() || null,
      format: body.format?.trim() || "constructed",
      venueName: body.venueName?.trim() || null,
      city: body.city?.trim() || null,
      country: body.country?.trim() || null,
      dateStart: new Date(body.dateStart),
      dateEnd: body.dateEnd ? new Date(body.dateEnd) : null,
      maxPlayers: body.maxPlayers ?? null,
      status: body.status ?? HostedEventStatus.DRAFT,
      seasonId: body.seasonId || null,
      tier: body.tier ?? TournamentTier.UNOFFICIAL,
      vodUrls: Array.isArray(body.vodUrls) ? body.vodUrls.filter(Boolean) : [],
      requireCurrentFormat: body.requireCurrentFormat === true,
    },
    include: hostedEventOwnerInclude,
  });
  if (event.status === HostedEventStatus.SCHEDULED) queueDiscordEventAnnouncement(event.id);
  res.status(201).json(event);
});

app.put("/api/hosted-events/:id", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const existing = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!existing) return;
  const body = req.body as {
    name?: string; description?: string | null; format?: string; venueName?: string | null;
    city?: string | null; country?: string | null; dateStart?: string; dateEnd?: string | null;
    maxPlayers?: number | null; status?: HostedEventStatus; seasonId?: string | null;
    tier?: TournamentTier; vodUrls?: string[]; requireCurrentFormat?: boolean;
  };
  const event = await prisma.hostedEvent.update({
    where: { id: existing.id },
    data: {
      name: body.name?.trim() || existing.name,
      description: body.description === undefined ? existing.description : (body.description?.trim() || null),
      format: body.format?.trim() || existing.format,
      venueName: body.venueName === undefined ? existing.venueName : (body.venueName?.trim() || null),
      city: body.city === undefined ? existing.city : (body.city?.trim() || null),
      country: body.country === undefined ? existing.country : (body.country?.trim() || null),
      dateStart: body.dateStart ? new Date(body.dateStart) : existing.dateStart,
      dateEnd: body.dateEnd === undefined ? existing.dateEnd : (body.dateEnd ? new Date(body.dateEnd) : null),
      maxPlayers: body.maxPlayers === undefined ? existing.maxPlayers : body.maxPlayers,
      status: body.status ?? existing.status,
      seasonId: body.seasonId === undefined ? existing.seasonId : (body.seasonId || null),
      tier: body.tier ?? existing.tier,
      vodUrls: Array.isArray(body.vodUrls) ? body.vodUrls.filter(Boolean) : existing.vodUrls,
      requireCurrentFormat: typeof body.requireCurrentFormat === "boolean" ? body.requireCurrentFormat : existing.requireCurrentFormat,
    },
    include: hostedEventOwnerInclude,
  });
  const announceable: HostedEventStatus[] = [HostedEventStatus.SCHEDULED, HostedEventStatus.COMPLETED];
  if (event.status !== existing.status && announceable.includes(event.status)) queueDiscordEventAnnouncement(event.id);
  res.json(event);
});

app.delete("/api/hosted-events/:id", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const existing = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!existing) return;
  await prisma.hostedEvent.update({ where: { id: existing.id }, data: { isActive: false, deletedAt: new Date(), status: HostedEventStatus.CANCELLED } });
  res.status(204).send();
});

/* ---------------------------------------------------------------------------
 * Fase B -- participantes de um HostedEvent e trava de deck. Adicionar/remover
 * participante e travar o deck só o dono do evento (ou ADMIN) pode fazer, via
 * loadOwnedHostedEvent. A trava em si é de mão única (ver comentário acima de
 * hostedEventParticipantInclude).
 * ------------------------------------------------------------------------- */

app.post("/api/hosted-events/:id/participants", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const body = req.body as { userId?: string };
  if (!body.userId) return res.status(400).json({ error: "Usuário é obrigatório." });
  const user = await prisma.user.findUnique({ where: { id: body.userId } });
  if (!user || !user.isActive) return res.status(404).json({ error: "Usuário não encontrado." });
  if (event.maxPlayers) {
    const count = await prisma.hostedEventParticipant.count({ where: { eventId: event.id } });
    if (count >= event.maxPlayers) return res.status(409).json({ error: "Limite de jogadores do evento já foi atingido." });
  }
  try {
    const participant = await prisma.hostedEventParticipant.create({
      data: { eventId: event.id, userId: body.userId },
      include: hostedEventParticipantInclude,
    });
    res.status(201).json(participant);
  } catch (err: any) {
    if (err?.code === "P2002") return res.status(409).json({ error: "Esse jogador já está inscrito neste evento." });
    throw err;
  }
});

app.delete("/api/hosted-events/:id/participants/:participantId", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const participant = await prisma.hostedEventParticipant.findFirst({ where: { id: String(req.params.participantId), eventId: event.id } });
  if (!participant) return res.status(404).json({ error: "Participante não encontrado." });
  // Deck já travado -- o resultado passa a fazer parte do histórico do evento e não
  // pode mais sumir do registro (mesma lógica de "não pode ser desfeito" da trava).
  if (participant.deckLockedAt) return res.status(403).json({ error: "Não é possível remover um participante com deck já travado." });
  // Fase C: idem se o participante já tem confronto registrado (mesmo sem resultado
  // lançado ainda) -- remover ia deixar HostedEventMatch.participantAId/BId órfão de
  // sentido na tabela de rodadas.
  const matchCount = await prisma.hostedEventMatch.count({
    where: { OR: [{ participantAId: participant.id }, { participantBId: participant.id }] },
  });
  if (matchCount > 0) return res.status(403).json({ error: "Não é possível remover um participante que já está em algum confronto." });
  await prisma.hostedEventParticipant.delete({ where: { id: participant.id } });
  res.status(204).send();
});

app.post("/api/hosted-events/:id/participants/:participantId/deck", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const participant = await prisma.hostedEventParticipant.findFirst({ where: { id: String(req.params.participantId), eventId: event.id } });
  if (!participant) return res.status(404).json({ error: "Participante não encontrado." });
  if (participant.deckLockedAt) return res.status(409).json({ error: "O deck deste participante já foi travado e não pode mais ser alterado." });
  const body = req.body as { deckId?: string };
  if (!body.deckId) return res.status(400).json({ error: "Deck é obrigatório." });
  const deck = await prisma.deck.findUnique({ where: { id: body.deckId } });
  // Só decks públicos do próprio participante podem ser travados -- o Hoster não tem
  // acesso a decks privados de terceiros (mesma regra do perfil público /u/:username).
  if (!deck || deck.userId !== participant.userId || deck.visibility !== "PUBLIC") {
    return res.status(404).json({ error: "Deck não encontrado no perfil público deste jogador." });
  }
  if (event.requireCurrentFormat) {
    const { rule, issues } = await deckFormatIssues(deck.id);
    if (issues.length) return res.status(400).json({ error: formatIssuesMessage(issues, rule), formatIssues: issues });
  }
  const deckSnapshotId = await createDeckSnapshot(deck.id);
  const updated = await prisma.hostedEventParticipant.update({
    where: { id: participant.id },
    data: { deckId: deck.id, deckSnapshotId, deckLockedAt: new Date() },
    include: hostedEventParticipantInclude,
  });
  res.json(updated);
});

/* ---------------------------------------------------------------------------
 * Fase C -- rodadas, confrontos e classificação de um HostedEvent. Pareamento e
 * lançamento de resultado são manuais (o Hoster monta os confrontos e digita quem
 * ganhou); o schema comporta um pareamento automático (Swiss) no futuro sem precisar
 * ser reescrito. participantBId nulo = bye, que já nasce com resultado BYE fixo.
 * ------------------------------------------------------------------------- */

async function computeHostedEventStandings(eventId: string) {
  const participants = await prisma.hostedEventParticipant.findMany({
    where: { eventId },
    select: {
      id: true,
      userId: true,
      deckSnapshotId: true,
      archetype: true,
      user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
      deckSnapshot: {
        select: {
          id: true,
          name: true,
          items: {
            select: {
              quantity: true,
              section: true,
              card: { select: { id: true, code: true, nameEn: true, namePt: true, color: true } },
            },
          },
        },
      },
    },
  });

  const rawMatches = await prisma.hostedEventMatch.findMany({
    where: { round: { eventId } },
    include: { round: { select: { roundNumber: true } } },
  });

  const swissParticipants: SwissParticipant[] = participants.map((p) => ({
    id: p.id,
    userId: p.userId,
    displayName: p.user.displayName || p.user.username,
    username: p.user.username,
    avatarUrl: p.user.avatarUrl,
    deckName: p.deckSnapshot?.name || null,
    deckSnapshotId: p.deckSnapshotId,
    isDropped: false,
  }));

  const swissMatches: SwissMatch[] = rawMatches.map((m) => ({
    id: m.id,
    roundNumber: m.round.roundNumber,
    tableNumber: m.tableNumber,
    participantAId: m.participantAId,
    participantBId: m.participantBId,
    result: m.result as SwissMatchResult,
  }));

  const standingRows = computeSwissStandings(swissParticipants, swissMatches);
  const pMap = new Map(participants.map((p) => [p.id, p]));

  return standingRows.map((row) => {
    const p = pMap.get(row.participantId);
    const colors = Array.from(
      new Set(
        (p?.deckSnapshot?.items || [])
          .map((item) => item.card.color)
          .filter((c): c is string => Boolean(c)),
      ),
    ).sort();

    return {
      participantId: row.participantId,
      rank: row.rank,
      user: p?.user ?? {
        id: row.userId,
        username: row.username || "",
        displayName: row.displayName,
        avatarUrl: row.avatarUrl,
      },
      hasDeck: Boolean(p?.deckSnapshotId),
      archetype: p?.archetype || null,
      colors,
      deckSnapshot: p?.deckSnapshot || null,
      points: row.matchPoints,
      wins: row.matchWins,
      draws: row.matchDraws,
      losses: row.matchLosses,
      byes: row.byes,
      played: row.matchesPlayed,
      omwPercent: row.omwPercent,
      ogwPercent: row.ogwPercent,
      gameWinRate: row.gameWinRate,
      matchWinRate: row.matchWinRate,
    };
  });
}

app.get("/api/hosted-events/:id/standings", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const standings = await computeHostedEventStandings(event.id);
  res.json(standings);
});

app.post("/api/hosted-events/:id/rounds", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const last = await prisma.hostedEventRound.findFirst({ where: { eventId: event.id }, orderBy: [{ roundNumber: "desc" }] });
  const round = await prisma.hostedEventRound.create({
    data: { eventId: event.id, roundNumber: (last?.roundNumber ?? 0) + 1 },
    include: hostedEventRoundInclude,
  });
  res.status(201).json(round);
});

app.put("/api/hosted-events/:id/rounds/:roundId", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const round = await prisma.hostedEventRound.findFirst({ where: { id: String(req.params.roundId), eventId: event.id } });
  if (!round) return res.status(404).json({ error: "Rodada não encontrada." });
  const body = req.body as { status?: HostedEventRoundStatus };
  if (!body.status) return res.status(400).json({ error: "Status é obrigatório." });
  const updated = await prisma.hostedEventRound.update({ where: { id: round.id }, data: { status: body.status }, include: hostedEventRoundInclude });
  res.json(updated);
});

app.delete("/api/hosted-events/:id/rounds/:roundId", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const round = await prisma.hostedEventRound.findFirst({ where: { id: String(req.params.roundId), eventId: event.id }, include: { matches: true } });
  if (!round) return res.status(404).json({ error: "Rodada não encontrada." });
  // Impede apagar uma rodada com resultado já lançado -- os pontos já contam pra
  // classificação, apagar silenciosamente reescreveria o histórico do evento.
  if (round.matches.some((m) => m.result !== HostedEventMatchResult.PENDING)) {
    return res.status(409).json({ error: "Não é possível remover uma rodada com resultados já lançados." });
  }
  await prisma.hostedEventRound.delete({ where: { id: round.id } });
  res.status(204).send();
});

app.post("/api/hosted-events/:id/rounds/:roundId/matches", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const round = await prisma.hostedEventRound.findFirst({ where: { id: String(req.params.roundId), eventId: event.id } });
  if (!round) return res.status(404).json({ error: "Rodada não encontrada." });
  const body = req.body as { participantAId?: string; participantBId?: string | null; tableNumber?: number | null };
  if (!body.participantAId) return res.status(400).json({ error: "Participante A é obrigatório." });
  if (body.participantBId && body.participantAId === body.participantBId) {
    return res.status(400).json({ error: "Os dois participantes do confronto precisam ser diferentes." });
  }
  const participantIds = [body.participantAId, body.participantBId].filter((v): v is string => !!v);
  const participants = await prisma.hostedEventParticipant.findMany({ where: { id: { in: participantIds }, eventId: event.id } });
  if (participants.length !== participantIds.length) return res.status(404).json({ error: "Participante não encontrado neste evento." });
  // Cada participante só pode aparecer em um confronto por rodada.
  const alreadyPaired = await prisma.hostedEventMatch.findFirst({
    where: { roundId: round.id, OR: [{ participantAId: { in: participantIds } }, { participantBId: { in: participantIds } }] },
  });
  if (alreadyPaired) return res.status(409).json({ error: "Um dos participantes já está em outro confronto nesta rodada." });
  const match = await prisma.hostedEventMatch.create({
    data: {
      roundId: round.id,
      tableNumber: body.tableNumber ?? null,
      participantAId: body.participantAId,
      participantBId: body.participantBId || null,
      // Sem adversário = bye -- já nasce com resultado definido (vitória automática).
      result: body.participantBId ? HostedEventMatchResult.PENDING : HostedEventMatchResult.BYE,
      reportedAt: body.participantBId ? null : new Date(),
    },
    include: hostedEventMatchInclude,
  });
  res.status(201).json(match);
});

app.put("/api/hosted-events/:id/rounds/:roundId/matches/:matchId", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const round = await prisma.hostedEventRound.findFirst({ where: { id: String(req.params.roundId), eventId: event.id } });
  if (!round) return res.status(404).json({ error: "Rodada não encontrada." });
  const match = await prisma.hostedEventMatch.findFirst({ where: { id: String(req.params.matchId), roundId: round.id } });
  if (!match) return res.status(404).json({ error: "Confronto não encontrado." });
  const body = req.body as { tableNumber?: number | null; result?: HostedEventMatchResult };
  const data: Prisma.HostedEventMatchUpdateInput = {};
  if (body.tableNumber !== undefined) data.tableNumber = body.tableNumber;
  if (body.result !== undefined) {
    // Bye (sem participantB) só pode continuar BYE -- não faz sentido lançar
    // vitória/derrota/empate pra um confronto sem adversário de verdade.
    if (!match.participantBId && body.result !== HostedEventMatchResult.BYE) {
      return res.status(400).json({ error: "Confronto sem adversário só pode ter resultado de bye." });
    }
    data.result = body.result;
    data.reportedAt = body.result === HostedEventMatchResult.PENDING ? null : new Date();
  }
  const updated = await prisma.hostedEventMatch.update({ where: { id: match.id }, data, include: hostedEventMatchInclude });
  res.json(updated);
});

app.delete("/api/hosted-events/:id/rounds/:roundId/matches/:matchId", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;
  const round = await prisma.hostedEventRound.findFirst({ where: { id: String(req.params.roundId), eventId: event.id } });
  if (!round) return res.status(404).json({ error: "Rodada não encontrada." });
  const match = await prisma.hostedEventMatch.findFirst({ where: { id: String(req.params.matchId), roundId: round.id } });
  if (!match) return res.status(404).json({ error: "Confronto não encontrado." });
  await prisma.hostedEventMatch.delete({ where: { id: match.id } });
  res.status(204).send();
});

/* ---------------------------------------------------------------------------
 * Terminal 3 -- Pareamento Suíço Automático, Top Cut, LGS TV Display e Check-in
 * ------------------------------------------------------------------------- */

// Gerar próxima rodada com pareamento Suíço determinístico
app.post("/api/hosted-events/:id/rounds/generate-swiss", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;

  if (event.participants.length < 2) {
    return res.status(400).json({ error: "Pelo menos 2 participantes são necessários para gerar rodadas suíças." });
  }

  // Verifica se há rodadas anteriores com partidas ainda pendentes
  const pendingMatch = await prisma.hostedEventMatch.findFirst({
    where: {
      round: { eventId: event.id },
      result: HostedEventMatchResult.PENDING,
    },
    include: { round: true },
  });
  if (pendingMatch) {
    return res.status(409).json({
      error: `A Rodada ${pendingMatch.round.roundNumber} ainda possui partidas pendentes de resultado.`,
    });
  }

  const previousMatches = await prisma.hostedEventMatch.findMany({
    where: { round: { eventId: event.id } },
    include: { round: { select: { roundNumber: true } } },
  });

  const lastRound = await prisma.hostedEventRound.findFirst({
    where: { eventId: event.id },
    orderBy: [{ roundNumber: "desc" }],
  });
  const nextRoundNumber = (lastRound?.roundNumber ?? 0) + 1;

  const swissParticipants: SwissParticipant[] = event.participants.map((p) => ({
    id: p.id,
    userId: p.userId,
    displayName: p.user.displayName || p.user.username,
    username: p.user.username,
    avatarUrl: p.user.avatarUrl,
    deckName: p.deckSnapshot?.name || null,
    deckSnapshotId: p.deckSnapshotId,
    isDropped: false,
  }));

  const swissMatches: SwissMatch[] = previousMatches.map((m) => ({
    id: m.id,
    roundNumber: m.round.roundNumber,
    tableNumber: m.tableNumber,
    participantAId: m.participantAId,
    participantBId: m.participantBId,
    result: m.result as SwissMatchResult,
  }));

  let pairings: GeneratedPairing[];
  try {
    pairings = generateSwissPairings(swissParticipants, swissMatches, nextRoundNumber);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Erro ao gerar pareamento suíço." });
  }

  const round = await prisma.hostedEventRound.create({
    data: {
      eventId: event.id,
      roundNumber: nextRoundNumber,
      status: HostedEventRoundStatus.IN_PROGRESS,
      matches: {
        create: pairings.map((p) => ({
          tableNumber: p.tableNumber,
          participantAId: p.participantAId,
          participantBId: p.participantBId || null,
          result: p.isBye ? HostedEventMatchResult.BYE : HostedEventMatchResult.PENDING,
          reportedAt: p.isBye ? new Date() : null,
        })),
      },
    },
    include: hostedEventRoundInclude,
  });

  if (event.status === HostedEventStatus.DRAFT || event.status === HostedEventStatus.SCHEDULED) {
    await prisma.hostedEvent.update({
      where: { id: event.id },
      data: { status: HostedEventStatus.IN_PROGRESS },
    });
  }

  res.status(201).json(round);
});

// Gerar chave eliminatória de Top Cut (Single Elimination)
app.post("/api/hosted-events/:id/top-cut/generate", authRequired, hosterRequired, async (req: RequestWithUser, res) => {
  const event = await loadOwnedHostedEvent(req, res, String(req.params.id));
  if (!event) return;

  const body = req.body as { cutSize?: 4 | 8 | 16 };
  const requestedSize = body.cutSize ?? (event.participants.length >= 16 ? 8 : 4);
  if (![4, 8, 16].includes(requestedSize)) {
    return res.status(400).json({ error: "Tamanho de Top Cut inválido (permitidos: 4, 8 ou 16)." });
  }

  const pendingMatch = await prisma.hostedEventMatch.findFirst({
    where: {
      round: { eventId: event.id },
      result: HostedEventMatchResult.PENDING,
    },
    include: { round: true },
  });
  if (pendingMatch) {
    return res.status(409).json({
      error: `Não é possível gerar o Top Cut enquanto a Rodada ${pendingMatch.round.roundNumber} tiver partidas pendentes.`,
    });
  }

  const rawMatches = await prisma.hostedEventMatch.findMany({
    where: { round: { eventId: event.id } },
    include: { round: { select: { roundNumber: true } } },
  });

  const swissParticipants: SwissParticipant[] = event.participants.map((p) => ({
    id: p.id,
    userId: p.userId,
    displayName: p.user.displayName || p.user.username,
    username: p.user.username,
    avatarUrl: p.user.avatarUrl,
    deckName: p.deckSnapshot?.name || null,
    deckSnapshotId: p.deckSnapshotId,
    isDropped: false,
  }));

  const swissMatches: SwissMatch[] = rawMatches.map((m) => ({
    id: m.id,
    roundNumber: m.round.roundNumber,
    tableNumber: m.tableNumber,
    participantAId: m.participantAId,
    participantBId: m.participantBId,
    result: m.result as SwissMatchResult,
  }));

  const standings = computeSwissStandings(swissParticipants, swissMatches);
  if (standings.length < requestedSize) {
    return res.status(400).json({
      error: `Participantes insuficientes para Top ${requestedSize} (apenas ${standings.length} disponíveis).`,
    });
  }

  let bracket: TopCutBracket;
  try {
    bracket = generateTopCutBracket(standings, swissParticipants, requestedSize as 4 | 8 | 16);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Erro ao gerar chave de Top Cut." });
  }

  const lastRound = await prisma.hostedEventRound.findFirst({
    where: { eventId: event.id },
    orderBy: [{ roundNumber: "desc" }],
  });
  const nextRoundNumber = (lastRound?.roundNumber ?? 0) + 1;

  const round = await prisma.hostedEventRound.create({
    data: {
      eventId: event.id,
      roundNumber: nextRoundNumber,
      status: HostedEventRoundStatus.IN_PROGRESS,
      matches: {
        create: bracket.matches.map((m) => ({
          tableNumber: m.tableNumber,
          participantAId: m.participantA.id,
          participantBId: m.participantB.id,
          result: HostedEventMatchResult.PENDING,
        })),
      },
    },
    include: hostedEventRoundInclude,
  });

  res.status(201).json({ round, bracketName: bracket.roundName });
});

// Endpoint público de LGS TV Display (otimizado para telas e projetores da loja)
app.get("/api/hosted-events/:id/tv", async (req, res) => {
  setPublicCache(res, 3, 10);
  const event = await prisma.hostedEvent.findFirst({
    where: { id: String(req.params.id), isActive: true },
    include: {
      hoster: { select: { id: true, username: true, displayName: true } },
      seasonRef: true,
      participants: {
        include: {
          user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
          deckSnapshot: {
            select: {
              id: true,
              name: true,
              items: {
                select: {
                  quantity: true,
                  section: true,
                  card: { select: { id: true, code: true, nameEn: true, namePt: true, color: true } },
                },
              },
            },
          },
        },
      },
      rounds: {
        include: {
          matches: {
            include: {
              participantA: {
                select: {
                  id: true,
                  archetype: true,
                  user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
                  deckSnapshot: { select: { name: true } },
                },
              },
              participantB: {
                select: {
                  id: true,
                  archetype: true,
                  user: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
                  deckSnapshot: { select: { name: true } },
                },
              },
            },
            orderBy: [{ tableNumber: "asc" }, { createdAt: "asc" }],
          },
        },
        orderBy: [{ roundNumber: "asc" }],
      },
    },
  });

  if (!event) {
    return res.status(404).json({ error: "Evento não encontrado." });
  }

  const standings = await computeHostedEventStandings(event.id);
  const inProgressRound = [...event.rounds].reverse().find((r) => r.status === HostedEventRoundStatus.IN_PROGRESS);
  const currentRound = inProgressRound || (event.rounds.length > 0 ? event.rounds[event.rounds.length - 1] : null);

  res.json({
    event: {
      id: event.id,
      name: event.name,
      description: event.description,
      venueName: event.venueName,
      city: event.city,
      country: event.country,
      format: event.format,
      requireCurrentFormat: event.requireCurrentFormat,
      status: event.status,
      dateStart: event.dateStart,
      dateEnd: event.dateEnd,
      maxPlayers: event.maxPlayers,
      hoster: event.hoster,
    },
    currentRound: currentRound
      ? {
          id: currentRound.id,
          roundNumber: currentRound.roundNumber,
          status: currentRound.status,
          matches: currentRound.matches.map((m) => ({
            id: m.id,
            tableNumber: m.tableNumber,
            result: m.result,
            reportedAt: m.reportedAt,
            participantA: {
              id: m.participantA.id,
              displayName: m.participantA.user.displayName || m.participantA.user.username,
              username: m.participantA.user.username,
              avatarUrl: m.participantA.user.avatarUrl,
              archetype: m.participantA.archetype,
              deckName: m.participantA.deckSnapshot?.name,
            },
            participantB: m.participantB
              ? {
                  id: m.participantB.id,
                  displayName: m.participantB.user.displayName || m.participantB.user.username,
                  username: m.participantB.user.username,
                  avatarUrl: m.participantB.user.avatarUrl,
                  archetype: m.participantB.archetype,
                  deckName: m.participantB.deckSnapshot?.name,
                }
              : null,
          })),
        }
      : null,
    totalRounds: event.rounds.length,
    standings,
    participantsCount: event.participants.length,
  });
});

// Status do jogador para check-in no evento
app.get("/api/hosted-events/:id/checkin-status", authOptional, async (req: RequestWithUser, res) => {
  const event = await prisma.hostedEvent.findFirst({
    where: { id: String(req.params.id), isActive: true },
    select: {
      id: true,
      name: true,
      venueName: true,
      city: true,
      format: true,
      requireCurrentFormat: true,
      status: true,
      dateStart: true,
      maxPlayers: true,
      hoster: { select: { displayName: true, username: true } },
    },
  });

  if (!event) return res.status(404).json({ error: "Evento não encontrado." });

  if (!req.user) {
    return res.json({ event, participant: null, isCheckedIn: false });
  }

  const participant = await prisma.hostedEventParticipant.findFirst({
    where: { eventId: event.id, userId: req.user.userId },
    include: hostedEventParticipantInclude,
  });

  res.json({
    event,
    participant,
    isCheckedIn: Boolean(participant?.deckLockedAt),
  });
});

// Check-in de jogador e trava irrevogável de decklist via DeckSnapshot
app.post("/api/hosted-events/:id/checkin", authRequired, async (req: RequestWithUser, res) => {
  const event = await prisma.hostedEvent.findFirst({
    where: { id: String(req.params.id), isActive: true },
  });

  if (!event) return res.status(404).json({ error: "Evento não encontrado." });

  if (event.status === HostedEventStatus.COMPLETED || event.status === HostedEventStatus.CANCELLED) {
    return res.status(400).json({ error: "Este evento já foi encerrado ou cancelado." });
  }

  const body = req.body as { deckId?: string };
  if (!body.deckId) return res.status(400).json({ error: "Selecione um deck para fazer o check-in." });

  const deck = await prisma.deck.findFirst({
    where: { id: body.deckId, userId: req.user!.userId },
    include: { items: { include: { card: true } } },
  });

  if (!deck) return res.status(404).json({ error: "Deck não encontrado na sua conta." });

  const legalityData = await loadDeckLegalityData();
  const legality = computeDeckLegality(
    deck.items.map((i) => ({
      cardModelId: i.card?.cardModelId ?? null,
      cardType: i.card?.cardType ?? "",
      color: i.card?.color ?? null,
      quantity: i.quantity,
      section: i.section || "main",
    })),
    legalityData,
  );

  if (!legality.valid) {
    return res.status(400).json({
      error: `Deck ilegal para torneio: ${legality.issues.map((issue) => issue.message).join("; ")}`,
    });
  }

  if (event.requireCurrentFormat) {
    const { rule, issues } = await deckFormatIssues(deck.id);
    if (issues.length) return res.status(400).json({ error: formatIssuesMessage(issues, rule), formatIssues: issues });
  }

  let participant = await prisma.hostedEventParticipant.findFirst({
    where: { eventId: event.id, userId: req.user!.userId },
  });

  if (participant && participant.deckLockedAt) {
    return res.status(409).json({ error: "Seu check-in e deck já foram travados neste evento." });
  }

  if (!participant) {
    if (event.maxPlayers) {
      const count = await prisma.hostedEventParticipant.count({ where: { eventId: event.id } });
      if (count >= event.maxPlayers) {
        return res.status(409).json({ error: "O limite de vagas deste evento já foi atingido." });
      }
    }
    participant = await prisma.hostedEventParticipant.create({
      data: { eventId: event.id, userId: req.user!.userId },
    });
  }

  const deckSnapshotId = await createDeckSnapshot(deck.id);

  const updated = await prisma.hostedEventParticipant.update({
    where: { id: participant.id },
    data: {
      deckId: deck.id,
      deckSnapshotId,
      deckLockedAt: new Date(),
    },
    include: hostedEventParticipantInclude,
  });

  res.json(updated);
});

/* ---------------------------------------------------------------------------
 * Motor de regras de deck (Pacote A) — lógica pura em server/deck-legality.ts
 * (testável sem subir o Express). Aqui só a parte que precisa do Prisma.
 * ------------------------------------------------------------------------- */
async function loadDeckLegalityData(): Promise<DeckLegalityData> {
  const [models, groups] = await Promise.all([
    prisma.cardModel.findMany({ where: { isActive: true, OR: [{ legalityStatus: "banned" }, { legalityStatus: "restricted" }] }, select: { id: true, legalityStatus: true, restrictedCopies: true } }),
    prisma.cardBanGroup.findMany({ where: { isActive: true }, include: { members: { where: { isActive: true }, select: { id: true } } } }),
  ]);
  const banned = new Set<string>(models.filter((m: any) => m.legalityStatus === "banned").map((m: any) => m.id as string));
  const restricted = new Map<string, number>(models.filter((m: any) => m.legalityStatus === "restricted").map((m: any) => [m.id as string, (m.restrictedCopies ?? 2) as number]));
  const banGroups = new Map<string, { label: string; maxDistinct: number; memberIds: Set<string> }>(
    groups.map((g: any) => [g.id as string, { label: g.label as string, maxDistinct: g.maxDistinct as number, memberIds: new Set<string>(g.members.map((m: any) => m.id as string)) }]),
  );
  return { banned, restricted, banGroups };
}

app.get("/api/decks/legality", async (_req, res) => {
  setPublicCache(res, 60, 300);
  const legality = await loadDeckLegalityData();
  const [bannedModels, restrictedModels, groups] = await Promise.all([
    prisma.cardModel.findMany({ where: { id: { in: [...legality.banned] } }, select: { id: true, code: true, nameEn: true, namePt: true } }),
    prisma.cardModel.findMany({ where: { id: { in: [...legality.restricted.keys()] } }, select: { id: true, code: true, nameEn: true, namePt: true, restrictedCopies: true } }),
    prisma.cardBanGroup.findMany({ where: { isActive: true }, include: { members: { where: { isActive: true }, select: { id: true, code: true, nameEn: true, namePt: true } } } }),
  ]);
  res.json({
    rules: { mainSize: DECK_MAIN_SIZE, resourceSize: DECK_RESOURCE_SIZE, maxColors: DECK_MAX_COLORS, maxCopiesDefault: DECK_MAX_COPIES_DEFAULT },
    banned: bannedModels,
    restricted: restrictedModels,
    banGroups: groups.map((g) => ({ id: g.id, label: g.label, maxDistinct: g.maxDistinct, note: g.note, members: g.members })),
  });
});

function attachDeckLegality(deck: any, legality: DeckLegalityData) {
  const items = (deck.items || []).map((item: any) => ({
    cardModelId: item.card?.cardModelId ?? null,
    cardType: item.card?.cardType ?? "",
    color: item.card?.color ?? null,
    quantity: item.quantity,
    section: item.section || "main",
  }));
  return { ...deck, legality: computeDeckLegality(items, legality) };
}

/** Resolve featuredCardIds (ids de CardModel, escolhidos como "estilo visual" do deck)
 *  pra imagem+nome de exibição — usado pra montar a capa dividida em duas metades (ver
 *  DeckListPage/DeckbuilderPage). Busca em lote pra não fazer 1 query por deck quando
 *  a rota devolve uma lista inteira. */
async function enrichDecksWithFeaturedCards(decks: any[], legality: DeckLegalityData) {
  const allIds = [...new Set(decks.flatMap((deck) => deck.featuredCardIds || []))];
  const models = allIds.length
    ? await prisma.cardModel.findMany({
        where: { id: { in: allIds } },
        include: { prints: { where: { isActive: true }, orderBy: [{ isPrimaryPrint: "desc" }, { createdAt: "asc" }], take: 1 } },
      })
    : [];
  const byId = new Map(models.map((model: any) => [model.id, {
    id: model.id,
    code: model.code,
    name: model.namePt || model.nameEn,
    imageUrl: model.prints[0]?.imageMediumUrl || model.prints[0]?.imageUrl || null,
    color: model.color || model.prints[0]?.color || null,
  }]));
  return decks.map((deck) => ({
    ...attachDeckLegality(deck, legality),
    featuredCards: (deck.featuredCardIds || []).map((id: string) => byId.get(id)).filter(Boolean),
  }));
}

app.get("/api/stats/popular-lr-cards", async (_req, res) => {
  setPublicCache(res, 30, 120);
  try {
    const publicDeckItems = await prisma.deckItem.findMany({
      where: {
        deck: { visibility: "PUBLIC" },
        card: {
          rarity: { in: ["Legend Rare", "LR", "LR+", "LR++"] },
        },
      },
      select: {
        deckId: true,
        card: {
          select: {
            id: true,
            code: true,
            nameEn: true,
            namePt: true,
            imageUrl: true,
            imageMediumUrl: true,
            rarity: true,
            color: true,
            cardType: true,
          },
        },
      },
    });

    const cardMap = new Map<string, {
      id: string;
      code: string;
      nameEn: string;
      namePt: string | null;
      imageUrl: string | null;
      imageMediumUrl: string | null;
      rarity: string;
      color: string | null;
      cardType: string | null;
      decks: Set<string>;
    }>();

    for (const item of publicDeckItems) {
      const code = item.card.code;
      if (!cardMap.has(code)) {
        cardMap.set(code, {
          id: item.card.id,
          code: item.card.code,
          nameEn: item.card.nameEn,
          namePt: item.card.namePt,
          imageUrl: item.card.imageUrl,
          imageMediumUrl: item.card.imageMediumUrl,
          rarity: item.card.rarity || "Legend Rare",
          color: item.card.color,
          cardType: item.card.cardType,
          decks: new Set(),
        });
      }
      cardMap.get(code)!.decks.add(item.deckId);
    }

    const results = Array.from(cardMap.values())
      .map((c) => ({
        id: c.id,
        code: c.code,
        nameEn: c.nameEn,
        namePt: c.namePt,
        imageUrl: c.imageUrl,
        imageMediumUrl: c.imageMediumUrl,
        rarity: c.rarity,
        color: c.color,
        cardType: c.cardType,
        deckCount: c.decks.size,
      }))
      .sort((a, b) => b.deckCount - a.deckCount);

    // Garante que todas as cartas tenham imagem recuperando a impressão primária/com imagem do mesmo código
    const missingImageCodes = results.filter((r) => !r.imageUrl && !r.imageMediumUrl).map((r) => r.code);
    if (missingImageCodes.length > 0) {
      const printsWithImages = await prisma.card.findMany({
        where: {
          code: { in: missingImageCodes },
          OR: [{ imageUrl: { not: null } }, { imageMediumUrl: { not: null } }],
        },
        orderBy: [{ isPrimaryPrint: "desc" }, { createdAt: "desc" }],
      });
      const printByCode = new Map(printsWithImages.map((p) => [p.code, p]));
      for (const r of results) {
        if (!r.imageUrl && !r.imageMediumUrl) {
          const p = printByCode.get(r.code);
          if (p) {
            r.imageUrl = p.imageUrl;
            r.imageMediumUrl = p.imageMediumUrl;
          }
        }
      }
    }

    if (results.length < 8) {
      const existingCodes = new Set(results.map((r) => r.code));
      const catalogLrs = await prisma.card.findMany({
        where: {
          isActive: true,
          rarity: { in: ["Legend Rare", "LR", "LR+", "LR++"] },
          code: { notIn: Array.from(existingCodes) },
        },
        distinct: ["code"],
        take: 8 - results.length,
        orderBy: [{ isPrimaryPrint: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          code: true,
          nameEn: true,
          namePt: true,
          imageUrl: true,
          imageMediumUrl: true,
          rarity: true,
          color: true,
          cardType: true,
        },
      });

      for (const card of catalogLrs) {
        results.push({
          id: card.id,
          code: card.code,
          nameEn: card.nameEn,
          namePt: card.namePt,
          imageUrl: card.imageUrl,
          imageMediumUrl: card.imageMediumUrl,
          rarity: card.rarity || "Legend Rare",
          color: card.color,
          cardType: card.cardType,
          deckCount: 0,
        });
      }
    }

    res.json(results);
  } catch (error) {
    console.error("Erro ao buscar cartas LR populares:", error);
    res.status(500).json({ error: "Falha ao calcular cartas populares." });
  }
});

// Listagem de Tokens Oficiais (T-001 até T-020 com arte e atributos)
app.get("/api/tokens", async (_req, res) => {
  setPublicCache(res, 300, 1800);
  try {
    const tokens = await prisma.card.findMany({
      where: {
        isActive: true,
        OR: [
          { code: { startsWith: "T-" } },
          { nameEn: { contains: "Token", mode: "insensitive" } },
        ],
      },
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        nameEn: true,
        namePt: true,
        ap: true,
        hp: true,
        color: true,
        trait: true,
        imageUrl: true,
        imageMediumUrl: true,
        thumbUrl: true,
      },
    });
    res.json(tokens);
  } catch (error) {
    console.error("Erro ao listar tokens:", error);
    res.status(500).json({ error: "Falha ao listar tokens." });
  }
});

// Metagame ATMI — Listagem consolidada de arquétipos táticos ativos
app.get("/api/stats/meta/archetypes", async (_req, res) => {
  setPublicCache(res, 30, 120);
  try {
    const archetypes = await getMetaArchetypes(prisma);
    res.json(archetypes);
  } catch (error) {
    console.error("Erro ao listar arquétipos de metagame:", error);
    res.status(500).json({ error: "Falha ao analisar arquétipos de metagame." });
  }
});

// Metagame ATMI — Análise analítica profunda do arquétipo (Core, Staples, Flex, Techs)
app.get("/api/stats/meta/archetypes/:key", async (req, res) => {
  setPublicCache(res, 30, 120);
  try {
    const key = decodeURIComponent(String(req.params.key));
    const breakdown = await getArchetypeBreakdown(prisma, key);
    if (!breakdown) {
      return res.status(404).json({ error: "Arquétipo não encontrado." });
    }
    res.json(breakdown);
  } catch (error) {
    console.error("Erro ao detalhar arquétipo:", error);
    res.status(500).json({ error: "Falha ao calcular métricas do arquétipo." });
  }
});

// Metagame ATMI — Recomendações preditivas para o Deckbuilder por Lift e Sinergia
app.post("/api/stats/meta/recommendations", async (req, res) => {
  try {
    const { cardCodes, colors } = req.body as { cardCodes?: string[]; colors?: string[] };
    if (!cardCodes || !Array.isArray(cardCodes)) {
      return res.status(400).json({ error: "`cardCodes` precisa ser um array de códigos de carta." });
    }
    const recommendations = await getMetaRecommendations(prisma, cardCodes.slice(0, 200), Array.isArray(colors) ? colors.slice(0, 10) : undefined);
    res.json(recommendations);
  } catch (error) {
    console.error("Erro ao gerar recomendações:", error);
    res.status(500).json({ error: "Falha ao gerar recomendações táticas." });
  }
});

app.post("/api/decks/:id/view", authOptional, async (req: RequestWithUser, res) => {
  const deckId = String(req.params.id);
  try {
    const deck = await prisma.deck.findUnique({
      where: { id: deckId },
      select: { id: true, userId: true, viewCount: true },
    });
    if (!deck) return res.status(404).json({ error: "Deck não encontrado." });

    const userId = req.user?.userId;
    if (userId && deck.userId === userId) {
      return res.json({ recorded: false, viewCount: deck.viewCount });
    }

    const ip = req.ip || req.socket.remoteAddress || "";
    const ua = (req.headers["user-agent"] as string) || "";
    const viewerHash = crypto.createHash("sha256").update(`${ip}::${ua}`).digest("hex");

    const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000);
    const recentView = await prisma.deckView.findFirst({
      where: {
        deckId,
        createdAt: { gte: thirtyMinsAgo },
        OR: [
          ...(userId ? [{ userId }] : []),
          { viewerHash },
        ],
      },
    });

    if (recentView) {
      return res.json({ recorded: false, viewCount: deck.viewCount });
    }

    await prisma.deckView.create({
      data: {
        deckId,
        userId: userId || null,
        viewerHash,
      },
    });

    const updated = await prisma.deck.update({
      where: { id: deckId },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true },
    });

    res.json({ recorded: true, viewCount: updated.viewCount });
  } catch (error) {
    console.error("Erro ao registrar visualização do deck:", error);
    res.status(500).json({ error: "Erro ao registrar visualização." });
  }
});

app.get("/api/decks/popular-recent", authOptional, async (req: RequestWithUser, res) => {
  setPublicCache(res, 15, 60);
  try {
    const rawDays = parseInt(String(req.query.days || "15"), 10);
    const days = isNaN(rawDays) ? 15 : Math.max(1, Math.min(30, rawDays));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const viewsGrouped = await prisma.deckView.groupBy({
      by: ["deckId"],
      where: {
        createdAt: { gte: since },
        deck: { visibility: "PUBLIC" },
      },
      _count: { _all: true },
      orderBy: { _count: { deckId: "desc" } },
      take: 5,
    });

    const topDeckIds = viewsGrouped.map((v) => v.deckId);
    const viewsMap = new Map(viewsGrouped.map((v) => [v.deckId, v._count._all]));

    let complementDecks: Array<{ id: string }> = [];
    if (topDeckIds.length < 5) {
      complementDecks = await prisma.deck.findMany({
        where: {
          visibility: "PUBLIC",
          id: { notIn: topDeckIds },
        },
        orderBy: [{ viewCount: "desc" }, { updatedAt: "desc" }],
        take: 5 - topDeckIds.length,
        select: { id: true },
      });
    }

    const allTargetIds = [...topDeckIds, ...complementDecks.map((d) => d.id)];
    if (!allTargetIds.length) {
      return res.json([]);
    }

    const decks = await prisma.deck.findMany({
      where: { id: { in: allTargetIds } },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            username: true,
            avatarUrl: true,
            createdAt: true,
          },
        },
        items: {
          where: { section: "main" },
          include: {
            card: {
              select: {
                id: true,
                code: true,
                cardModelId: true,
                nameEn: true,
                namePt: true,
                imageUrl: true,
                imageMediumUrl: true,
                color: true,
                cardType: true,
                rarity: true,
                cost: true,
                level: true,
              },
            },
          },
        },
        likes: req.user?.userId ? { where: { userId: req.user.userId }, select: { id: true } } : false,
      },
    });

    const deckById = new Map(decks.map((d) => [d.id, d]));
    const formatted = allTargetIds
      .map((id) => {
        const deck = deckById.get(id);
        if (!deck) return null;

        let featured: Array<{ id: string; code: string; name: string; imageUrl: string | null; color: string | null }> = [];
        if (deck.featuredCardIds && deck.featuredCardIds.length) {
          const featuredItems = deck.items.filter((i) => deck.featuredCardIds.includes(i.card.cardModelId || i.card.id));
          featured = featuredItems.slice(0, 4).map((i) => ({
            id: i.card.id,
            code: i.card.code,
            name: i.card.namePt || i.card.nameEn,
            imageUrl: i.card.imageMediumUrl || i.card.imageUrl,
            color: i.card.color,
          }));
        }
        if (featured.length < 4) {
          const existingCardIds = new Set(featured.map((f) => f.id));
          const sortedItems = [...deck.items]
            .filter((i) => !existingCardIds.has(i.card.id))
            .sort((a, b) => {
              const rA = (a.card.rarity || "").includes("LR") ? 3 : (a.card.rarity || "").includes("R") ? 2 : 1;
              const rB = (b.card.rarity || "").includes("LR") ? 3 : (b.card.rarity || "").includes("R") ? 2 : 1;
              return rB - rA || (b.card.level ?? 0) - (a.card.level ?? 0) || (b.card.cost ?? 0) - (a.card.cost ?? 0);
            });

          for (const item of sortedItems) {
            if (featured.length >= 4) break;
            featured.push({
              id: item.card.id,
              code: item.card.code,
              name: item.card.namePt || item.card.nameEn,
              imageUrl: item.card.imageMediumUrl || item.card.imageUrl,
              color: item.card.color,
            });
          }
        }

        const userAgeDays = deck.user?.createdAt ? Math.floor((Date.now() - new Date(deck.user.createdAt).getTime()) / (1000 * 60 * 60 * 24)) : 1;
        const pilotLevel = Math.max(1, Math.min(99, Math.floor(userAgeDays / 10) + 1));

        return {
          id: deck.id,
          shareId: deck.shareId,
          name: deck.name,
          coverImage: deck.coverImage,
          viewCount: deck.viewCount,
          recentViews: viewsMap.get(deck.id) ?? deck.viewCount,
          likeCount: deck.likeCount,
          hasLiked: Array.isArray(deck.likes) && deck.likes.length > 0,
          createdAt: deck.createdAt,
          updatedAt: deck.updatedAt,
          user: deck.user
            ? {
                id: deck.user.id,
                displayName: deck.user.displayName,
                username: deck.user.username,
                avatarUrl: deck.user.avatarUrl,
                level: pilotLevel,
              }
            : null,
          featuredCards: featured,
        };
      })
      .filter(Boolean);

    res.json(formatted);
  } catch (error) {
    console.error("Erro ao buscar decks populares recentes:", error);
    res.status(500).json({ error: "Falha ao buscar decks populares recentes." });
  }
});

app.post("/api/decks/:id/like", authRequired, async (req: RequestWithUser, res) => {
  const deckId = String(req.params.id);
  const userId = req.user!.userId;
  try {
    const deck = await prisma.deck.findUnique({
      where: { id: deckId },
      select: { id: true, likeCount: true },
    });
    if (!deck) return res.status(404).json({ error: "Deck não encontrado." });

    const existingLike = await prisma.deckLike.findUnique({
      where: { deckId_userId: { deckId, userId } },
    });

    if (existingLike) {
      await prisma.deckLike.delete({ where: { id: existingLike.id } });
      const updated = await prisma.deck.update({
        where: { id: deckId },
        data: { likeCount: { decrement: 1 } },
        select: { likeCount: true },
      });
      return res.json({ liked: false, likeCount: Math.max(0, updated.likeCount) });
    } else {
      await prisma.deckLike.create({
        data: { deckId, userId },
      });
      const updated = await prisma.deck.update({
        where: { id: deckId },
        data: { likeCount: { increment: 1 } },
        select: { likeCount: true },
      });
      return res.json({ liked: true, likeCount: updated.likeCount });
    }
  } catch (error) {
    console.error("Erro ao alternar curtida do deck:", error);
    res.status(500).json({ error: "Erro ao processar curtida." });
  }
});

app.get("/api/decks/:id/like-status", authOptional, async (req: RequestWithUser, res) => {
  const deckId = String(req.params.id);
  try {
    const deck = await prisma.deck.findUnique({
      where: { id: deckId },
      select: { id: true, likeCount: true },
    });
    if (!deck) return res.status(404).json({ error: "Deck não encontrado." });

    let liked = false;
    if (req.user?.userId) {
      const existing = await prisma.deckLike.findUnique({
        where: { deckId_userId: { deckId, userId: req.user.userId } },
      });
      liked = Boolean(existing);
    }
    res.json({ liked, likeCount: deck.likeCount });
  } catch {
    res.status(500).json({ error: "Erro ao consultar status de curtida." });
  }
});

app.get("/api/decks/public", authOptional, async (req: RequestWithUser, res) => {
  setPublicCache(res, 15, 60);
  try {
    const pagination = getPagination(req.query, { pageSize: 12, maxPageSize: 50 });
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const author = typeof req.query.author === "string" ? req.query.author.trim() : "";
    const color = typeof req.query.color === "string" ? req.query.color.trim() : "";
    const unit = typeof req.query.unit === "string" ? req.query.unit.trim() : "";
    const mainUnit = typeof req.query.mainUnit === "string" ? req.query.mainUnit.trim() : "";
    const sort = typeof req.query.sort === "string" ? req.query.sort.trim() : "recent";
    const exactColor = req.query.exactColor === "true" || req.query.exactColor === "1";
    const starterDecksOnly = req.query.starterDecksOnly === "true" || req.query.starterDecksOnly === "1";
    const dateRange = typeof req.query.dateRange === "string" ? req.query.dateRange.trim() : "";
    const startDate = typeof req.query.startDate === "string" ? req.query.startDate.trim() : "";
    const endDate = typeof req.query.endDate === "string" ? req.query.endDate.trim() : "";

    const andConditions: any[] = [{ visibility: "PUBLIC" }];

    if (startDate || endDate) {
      const dateFilter: any = {};
      if (startDate) {
        const d = new Date(startDate);
        if (!isNaN(d.getTime())) dateFilter.gte = d;
      }
      if (endDate) {
        const d = new Date(`${endDate}T23:59:59.999Z`);
        if (!isNaN(d.getTime())) dateFilter.lte = d;
      }
      if (Object.keys(dateFilter).length > 0) {
        andConditions.push({ createdAt: dateFilter });
      }
    } else if (dateRange === "3months") {
      andConditions.push({
        createdAt: { gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) },
      });
    } else if (dateRange === "6months") {
      andConditions.push({
        createdAt: { gte: new Date(Date.now() - 180 * 24 * 60 * 60 * 1000) },
      });
    }

    if (starterDecksOnly) {
      andConditions.push({
        OR: [
          { name: { contains: "ST0", mode: "insensitive" } },
          { name: { contains: "Starter", mode: "insensitive" } },
          {
            items: {
              every: {
                card: {
                  code: { startsWith: "ST" },
                },
              },
            },
          },
        ],
      });
    }

    if (q) {
      andConditions.push({
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { user: { username: { contains: q, mode: "insensitive" } } },
          { user: { displayName: { contains: q, mode: "insensitive" } } },
        ],
      });
    }

    if (author) {
      andConditions.push({
        user: {
          OR: [
            { username: { contains: author, mode: "insensitive" } },
            { displayName: { contains: author, mode: "insensitive" } },
          ],
        },
      });
    }

    if (color) {
      const colors = color.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean);
      if (colors.length > 0) {
        andConditions.push({
          items: {
            some: {
              card: {
                color: { in: colors },
              },
            },
          },
        });
        if (exactColor) {
          andConditions.push({
            items: {
              none: {
                card: {
                  color: { notIn: colors, not: null },
                },
              },
            },
          });
        }
      }
    }

    if (unit) {
      andConditions.push({
        items: {
          some: {
            card: {
              cardType: "UNIT",
              OR: [
                { namePt: { contains: unit, mode: "insensitive" } },
                { nameEn: { contains: unit, mode: "insensitive" } },
                { code: { contains: unit, mode: "insensitive" } },
              ],
            },
          },
        },
      });
    }

    if (mainUnit) {
      andConditions.push({
        items: {
          some: {
            card: {
              rarity: { in: ["Legend Rare", "LR", "LR+", "LR++"] },
              OR: [
                { namePt: { contains: mainUnit, mode: "insensitive" } },
                { nameEn: { contains: mainUnit, mode: "insensitive" } },
                { code: { contains: mainUnit, mode: "insensitive" } },
              ],
            },
          },
        },
      });
    }

    const where = { AND: andConditions };

    let orderBy: any = [{ createdAt: "desc" }];
    if (sort === "views_desc") {
      orderBy = [{ viewCount: "desc" }, { createdAt: "desc" }];
    } else if (sort === "likes_desc") {
      orderBy = [{ likeCount: "desc" }, { createdAt: "desc" }];
    } else if (sort === "oldest") {
      orderBy = [{ createdAt: "asc" }];
    } else if (sort === "name_asc") {
      orderBy = [{ name: "asc" }];
    } else if (sort === "name_desc") {
      orderBy = [{ name: "desc" }];
    }

    const legality = await loadDeckLegalityData();

    if (pagination.enabled) {
      const [rawItems, total] = await Promise.all([
        prisma.deck.findMany({
          where,
          include: {
            user: { select: PUBLIC_USER_SELECT },
            items: { include: { card: true } },
            likes: req.user?.userId ? { where: { userId: req.user.userId }, select: { id: true } } : false,
          },
          orderBy,
          skip: pagination.skip,
          take: pagination.pageSize,
        }),
        prisma.deck.count({ where }),
      ]);

      const enriched = await enrichDecksWithFeaturedCards(rawItems, legality);
      const items = enriched.map((deck: any, idx: number) => ({
        ...deck,
        user: rawItems[idx]?.user ?? null,
        hasLiked: Array.isArray(rawItems[idx]?.likes) && rawItems[idx].likes.length > 0,
      }));

      const totalPages = Math.max(1, Math.ceil(total / pagination.pageSize));
      return res.json({
        items,
        page: pagination.page,
        pageSize: pagination.pageSize,
        total,
        totalPages,
        hasMore: pagination.page < totalPages,
      });
    }

    const rawItems = await prisma.deck.findMany({
      where,
      include: {
        user: { select: PUBLIC_USER_SELECT },
        items: { include: { card: true } },
        likes: req.user?.userId ? { where: { userId: req.user.userId }, select: { id: true } } : false,
      },
      orderBy,
      take: 50,
    });

    const enriched = await enrichDecksWithFeaturedCards(rawItems, legality);
    const items = enriched.map((deck: any, idx: number) => ({
      ...deck,
      user: rawItems[idx]?.user ?? null,
      hasLiked: Array.isArray(rawItems[idx]?.likes) && rawItems[idx].likes.length > 0,
    }));

    res.json(items);
  } catch (error) {
    console.error("Erro ao listar decks públicos:", error);
    res.status(500).json({ error: "Erro interno ao listar decks públicos." });
  }
});

app.get("/api/decks/share/:shareId", authOptional, async (req: RequestWithUser, res) => {
  setPublicCache(res, 20, 90);
  const shareId = String(req.params.shareId);
  const deck = await prisma.deck.findUnique({
    where: { shareId },
    include: {
      user: { select: PUBLIC_USER_SELECT },
      items: { include: { card: true } },
      likes: req.user?.userId ? { where: { userId: req.user.userId }, select: { id: true } } : false,
    },
  });
  if (!deck || deck.visibility === "PRIVATE") return res.status(404).json({ error: "Deck não encontrado." });
  const legality = await loadDeckLegalityData();
  const enriched = await attachMaybeCards((await enrichDecksWithFeaturedCards([deck], legality))[0]);
  res.json({
    ...enriched,
    hasLiked: Array.isArray(deck.likes) && deck.likes.length > 0,
  });
});

app.get("/api/decks/me", authRequired, async (req: RequestWithUser, res) => {
  setPrivateCache(res, 10, 30);
  const pagination = getPagination(req.query, { pageSize: 12, maxPageSize: 50 });
  const where = { userId: req.user!.userId };
  const legality = await loadDeckLegalityData();

  if (pagination.enabled) {
    const [items, total] = await Promise.all([
      prisma.deck.findMany({
        where,
        include: { items: { include: { card: true } } },
        orderBy: [{ updatedAt: "desc" }],
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.deck.count({ where }),
    ]);
    return res.json({ items: await enrichDecksWithFeaturedCards(items, legality), page: pagination.page, pageSize: pagination.pageSize, total, totalPages: Math.max(1, Math.ceil(total / pagination.pageSize)) });
  }

  const decks = await prisma.deck.findMany({
    where,
    include: { items: { include: { card: true } } },
    orderBy: [{ updatedAt: "desc" }],
  });
  res.json(await enrichDecksWithFeaturedCards(decks, legality));
});

app.get("/api/decks/me/:id", authRequired, async (req: RequestWithUser, res) => {
  setPrivateCache(res, 10, 30);
  const deck = await prisma.deck.findFirst({
    where: { id: String(req.params.id), userId: req.user!.userId },
    include: { items: { include: { card: true } } },
  });
  if (!deck) return res.status(404).json({ error: "Deck não encontrado." });
  const legality = await loadDeckLegalityData();
  res.json(await attachMaybeCards((await enrichDecksWithFeaturedCards([deck], legality))[0]));
});

/** Confere que todo cardId do payload é uma impressão (Card) de verdade antes de
 *  tentar gravar — sem isso, um id inválido (ex: id de CardModel por engano, como
 *  o deckbuilder mandava antes da correção da Fase B1) só aparecia como erro 500
 *  cru de violação de chave estrangeira no Postgres. */
async function findInvalidDeckCardIds(items: Array<{ cardId: string }>): Promise<string[]> {
  const ids = [...new Set(items.map((item) => item.cardId))];
  if (!ids.length) return [];
  const found = await prisma.card.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const foundIds = new Set(found.map((card) => card.id));
  return ids.filter((id) => !foundIds.has(id));
}

/** Garante 10 recursos sempre, no servidor -- rede de seguranca independente do
 * auto-preenchimento do client (DeckbuilderPage.tsx), que so roda dentro do editor.
 * Sem isso, um deck que chegou aqui por outro caminho (corrida entre salvar rapido
 * demais e o efeito do client ainda nao ter rodado, importacao, etc) fica salvo com
 * resource incompleto pra sempre, aparecendo "pendente" na lista sem o usuario saber
 * por que (a contagem de recurso nem aparece mais na tela, so o principal). Mesma
 * logica de completar a diferenca com a arte de menor codigo, ja testada isolada
 * quando construi a versao do client. */
async function topUpDeckResources(items: Array<{ cardId: string; quantity: number; section?: string }>): Promise<Array<{ cardId: string; quantity: number; section?: string }>> {
  const resourceTotal = items.filter((item) => (item.section ?? "main") === "resource").reduce((sum, item) => sum + item.quantity, 0);
  const missing = DECK_RESOURCE_SIZE - resourceTotal;
  if (missing <= 0) return items;
  const defaultResource = await prisma.card.findFirst({ where: { cardType: "RESOURCE", isActive: true }, orderBy: { code: "asc" }, select: { id: true } });
  if (!defaultResource) return items; // catalogo sem resource cadastrado -- nada a fazer, nao trava o salvamento por isso
  const existingIndex = items.findIndex((item) => (item.section ?? "main") === "resource" && item.cardId === defaultResource.id);
  if (existingIndex >= 0) {
    return items.map((item, i) => (i === existingIndex ? { ...item, quantity: item.quantity + missing } : item));
  }
  return [...items, { cardId: defaultResource.id, quantity: missing, section: "resource" }];
}

const DECK_VISIBILITIES = new Set<string>(["PRIVATE", "UNLISTED", "PUBLIC"]);

/** Organização do deckbuilder (maybeboard, categorias, ordem manual): limpa o que veio do navegador e tira do
 *  maybeboard as cartas que não existem. `undefined` = o cliente não mandou (cliente antigo) → não mexe. */
async function cleanBuilderLayout(raw: unknown): Promise<Prisma.InputJsonValue | typeof Prisma.DbNull | undefined> {
  if (raw === undefined) return undefined;
  const layout = sanitizeDeckLayout(raw);
  const invalid = new Set(await findInvalidDeckCardIds(layout.maybe));
  if (invalid.size) layout.maybe = layout.maybe.filter((entry) => !invalid.has(entry.cardId));
  return isDeckLayoutEmpty(layout) ? Prisma.DbNull : (layout as unknown as Prisma.InputJsonValue);
}

/** Junta ao deck as impressões das cartas do maybeboard, para o deckbuilder e a página do deck mostrarem as imagens. */
async function attachMaybeCards<T extends { builderLayout?: unknown }>(deck: T): Promise<T & { maybeCards: unknown[] }> {
  const ids = sanitizeDeckLayout(deck.builderLayout).maybe.map((entry) => entry.cardId);
  const maybeCards = ids.length ? await prisma.card.findMany({ where: { id: { in: ids } } }) : [];
  return { ...deck, maybeCards };
}

app.post("/api/decks/me", authRequired, async (req: RequestWithUser, res) => {
  const { name, format, visibility, notes, coverImage, featuredCardIds, isPrimary, items, builderLayout } = req.body as {
    name: string;
    format: string;
    visibility: "PRIVATE" | "UNLISTED" | "PUBLIC";
    notes?: string;
    coverImage?: string | null;
    featuredCardIds?: string[];
    isPrimary?: boolean;
    items: Array<{ cardId: string; quantity: number; section?: string }>;
    builderLayout?: unknown;
  };

  if (isPrimary) await prisma.deck.updateMany({ where: { userId: req.user!.userId }, data: { isPrimary: false } });
  const invalidIds = await findInvalidDeckCardIds(items || []);
  if (invalidIds.length) return res.status(400).json({ error: `Carta(s) inválida(s) no deck: ${invalidIds.join(", ")}. Recarregue a página e tente de novo.` });
  const completeItems = await topUpDeckResources(items || []);
  const deck = await prisma.deck.create({
    data: {
      userId: req.user!.userId,
      name,
      format,
      // deck novo é público, a não ser que o dono escolha outra visibilidade
      visibility: DECK_VISIBILITIES.has(visibility) ? visibility : "PUBLIC",
      notes,
      coverImage: coverImage || null,
      featuredCardIds: Array.isArray(featuredCardIds) ? featuredCardIds.filter(Boolean).slice(0, 2) : [],
      isPrimary: Boolean(isPrimary),
      builderLayout: (await cleanBuilderLayout(builderLayout)) ?? Prisma.DbNull,
      items: { create: completeItems.map((item) => ({ cardId: item.cardId, quantity: item.quantity, section: item.section ?? "main" })) },
    },
    include: { items: true },
  });
  res.status(201).json(deck);
});

app.put("/api/decks/me/:id", authRequired, async (req: RequestWithUser, res) => {
  const deckId = String(req.params.id);
  const { name, format, visibility, notes, coverImage, featuredCardIds, isPrimary, items, builderLayout } = req.body as {
    name: string;
    format: string;
    visibility: "PRIVATE" | "UNLISTED" | "PUBLIC";
    notes?: string;
    coverImage?: string | null;
    featuredCardIds?: string[];
    isPrimary?: boolean;
    items: Array<{ cardId: string; quantity: number; section?: string }>;
    builderLayout?: unknown;
  };
  const existing = await prisma.deck.findFirst({ where: { id: deckId, userId: req.user!.userId } });
  if (!existing) return res.status(404).json({ error: "Deck não encontrado." });
  const invalidIds = await findInvalidDeckCardIds(items || []);
  if (invalidIds.length) return res.status(400).json({ error: `Carta(s) inválida(s) no deck: ${invalidIds.join(", ")}. Recarregue a página e tente de novo.` });
  if (isPrimary) await prisma.deck.updateMany({ where: { userId: req.user!.userId }, data: { isPrimary: false } });
  const cleanLayout = await cleanBuilderLayout(builderLayout);
  await prisma.deckItem.deleteMany({ where: { deckId } });
  const completeItems = await topUpDeckResources(items || []);
  const deck = await prisma.deck.update({
    where: { id: deckId },
    data: {
      name,
      format,
      // na edição, sem valor válido mantém a visibilidade atual
      visibility: DECK_VISIBILITIES.has(visibility) ? visibility : existing.visibility,
      notes,
      coverImage: coverImage || null,
      featuredCardIds: Array.isArray(featuredCardIds) ? featuredCardIds.filter(Boolean).slice(0, 2) : [],
      isPrimary: Boolean(isPrimary),
      ...(cleanLayout === undefined ? {} : { builderLayout: cleanLayout }),
      items: { create: completeItems.map((item) => ({ cardId: item.cardId, quantity: item.quantity, section: item.section ?? "main" })) },
    },
    include: { items: true },
  });
  res.json(deck);
});

app.delete("/api/decks/me/:id", authRequired, async (req: RequestWithUser, res) => {
  const deckId = String(req.params.id);
  const existing = await prisma.deck.findFirst({ where: { id: deckId, userId: req.user!.userId } });
  if (!existing) return res.status(404).json({ error: "Deck não encontrado." });
  await prisma.deck.delete({ where: { id: deckId } });
  res.status(204).send();
});

/* ---------------------------------------------------------------------------
 * Simulador — passo 4 (docs/18-simulador-fase1-motor-e-dsl.md). Wave
 * original (2026-08-29): sandbox restrito a admin/hoster, criação/entrada
 * manual de partida. Wave "Simulador Beta" (2026-08-30, decisão do Willen):
 * aberto a QUALQUER usuário logado, 1 fila de matchmaking automática (cada
 * jogador só escolhe o próprio deck — ST01/ST02, qualquer combinação — e
 * espera; ao ter 2 na fila, a partida é criada e os 2 assentos preenchidos
 * sozinhos), timer de 90s por decisão (o servidor age sozinho se estourar,
 * ver `matchStore.ts`) e W.O. por abandono depois de 3min sem sinal de vida
 * do oponente (nunca automático — só destrava um botão pro outro lado).
 *
 * As rotas de criar/entrar manualmente numa partida específica continuam
 * existindo (usadas internamente pelo pareamento da fila, e como fallback
 * de depuração), mas ficam `hosterRequired` — não fazem mais parte do fluxo
 * normal de um jogador, que agora é só a fila.
 *
 * O motor real (`GameState`) nunca sai daqui — só a visão redigida de cada
 * jogador mais os metadados de partida (timer/presença), via `MatchView`
 * (ver `matchViewFor`, `src/modules/simulator/server/matchStore.ts`).
 * ------------------------------------------------------------------------- */

/**
 * docs/debates 2026-09-13 (Fase 1) introduziu um kill-switch (`ENABLE_GD01_ONLINE`)
 * pra liberar GD01 na Fila Online/Convite Direto aos poucos, depois de 72h de
 * canário sem exceção real — o canário passou e o Willen pediu (2026-09-14)
 * pra deixar os 4 decks de GD01 disponíveis incondicionalmente, junto com
 * ST01, em TODAS as modalidades (Fila Online, Convite Direto, Treino Solo).
 * O kill-switch foi removido; `validateDeckPayload` continua sendo a rede de
 * segurança real (roda pra QUALQUER deck, preset ou do próprio jogador).
 */
const SIMULATOR_DECKS: Record<string, () => DeckList> = {
  ST01: buildSt01DeckList,
  ST02: buildSt02DeckList,
  ST03: buildSt03DeckList,
  ST04: buildSt04DeckList,
  ST05: buildSt05DeckList,
  ...Object.fromEntries(Object.entries(GD01_TEST_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(META_DECKS_GD02_ERA).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(GD03_TEST_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(GD04_TEST_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(ST09_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(GD05_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(ST10_TEST_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(EB01_TEST_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(ST11_TO_14_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(GD06_TEST_DECKS).map(([key, deck]) => [key, deck.build])),
  ...Object.fromEntries(Object.entries(TEST_VER_DECKS).map(([key, deck]) => [key, deck.build])),
};

function resolveDeckKey(raw: unknown): { key: string; build: () => DeckList } | null {
  const key = typeof raw === "string" ? raw.toUpperCase() : "";
  // `hasOwn`: chave vem do corpo HTTP — nunca resolver herança do protótipo.
  const build = Object.hasOwn(SIMULATOR_DECKS, key) ? SIMULATOR_DECKS[key] : undefined;
  return build ? { key, build } : null;
}

type SimulatorDeckResolution = { ok: true; key: string; build: () => DeckList } | { ok: false; message: string };

/**
 * Resolve um deckId pra Fila Online/Convite Direto (REST `queue/join` e os
 * eventos `queue:join`/`challenge:create`/`challenge:accept` do socket) —
 * aceita tanto um preset (`SIMULATOR_DECKS`) quanto o id de um deck salvo no
 * Hangar do PRÓPRIO `userId` chamador (docs/debates 2026-09-14, pedido do
 * Willen: "permita que o usuário use o seu próprio deck" em todas as
 * modalidades). Sempre valida cobertura (`validateDeckPayload`/
 * `checkUserDeckSimulatorCoverage`) antes de aprovar — nunca confia no
 * cliente, mesmo que a UI já tenha mostrado o deck como "verde".
 */
async function resolveOnlineSimulatorDeck(raw: unknown, userId: string): Promise<SimulatorDeckResolution> {
  const rawStr = typeof raw === "string" ? raw.trim() : "";
  if (!rawStr) return { ok: false, message: "Selecione um deck." };

  const preset = resolveDeckKey(rawStr);
  if (preset) {
    const validation = validateDeckPayload(preset.build());
    if (!validation.valid) {
      return { ok: false, message: `Deck "${preset.key}" tem carta(s) sem cobertura no motor: ${validation.unplayableCards.join(", ")}.` };
    }
    return { ok: true, key: preset.key, build: preset.build };
  }

  const dbDeck = await prisma.deck.findFirst({
    where: { id: rawStr, userId },
    include: { items: { include: { card: true } } },
  });
  if (!dbDeck) {
    return {
      ok: false,
      message: `Deck "${rawStr}" não encontrado — use um dos starters (${Object.keys(SIMULATOR_DECKS).join(", ")}) ou um deck salvo no seu Hangar.`,
    };
  }
  const coverage = checkUserDeckSimulatorCoverage(dbDeck);
  if (!coverage.valid) {
    const detail = coverage.unplayableCards.length ? coverage.unplayableCards.join(", ") : (coverage.reason ?? "estrutura inválida");
    return {
      ok: false,
      message: `Seu deck "${dbDeck.name}" tem carta(s) sem cobertura no simulador: ${detail}. Troque essas cartas ou use um deck oficial.`,
    };
  }
  const list = coverage.list!;
  return { ok: true, key: dbDeck.id, build: () => list };
}

function matchSummary(match: ReturnType<typeof getMatch>) {
  if (!match) return null;
  return {
    id: match.id,
    seats: {
      A: match.seats.A ? { userId: match.seats.A.userId, displayName: match.seats.A.displayName } : null,
      B: match.seats.B ? { userId: match.seats.B.userId, displayName: match.seats.B.displayName } : null,
    },
    deckKeys: publicDeckKeys(match),
    turnNumber: match.state.turnNumber,
    activePlayer: match.state.activePlayer,
    phase: match.state.phase,
    gameOver: match.state.gameOver,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt,
    version: match.version,
  };
}

// --- Fila de matchmaking ("Simulador Beta") — qualquer usuário logado. ---

app.post("/api/simulator/queue/join", authRequired, async (req: RequestWithUser, res) => {
  const body = req.body as { deck?: string; mode?: string };
  const mode = body.mode === "ranked" ? "ranked" : "casual";
  const resolved = await resolveOnlineSimulatorDeck(body.deck, req.user!.userId);
  if (!resolved.ok) return res.status(400).json({ error: resolved.message });
  if (mode === "ranked") {
    const problem = await rankedDeckProblem(body.deck, req.user!.userId, resolved);
    if (problem) return res.status(400).json({ error: problem });
  }
  const status = joinQueue({ userId: req.user!.userId, displayName: req.user!.username, deckKey: resolved.key, deckList: resolved.build(), mode });
  res.json(status);
});

/**
 * Ranqueada: o deck precisa estar no formato da temporada atual (rotação, src/lib/format-rotation.ts).
 * Deck salvo usa a coleção de cada impressão escolhida; deck pronto usa o código das cartas.
 */
async function rankedDeckProblem(raw: unknown, userId: string, resolved: Extract<SimulatorDeckResolution, { ok: true }>): Promise<string | null> {
  const rule = await loadFormatRule();
  if (!hasRotation(rule)) return null;
  const rawStr = typeof raw === "string" ? raw.trim() : "";
  const ownDeck = rawStr && !resolveDeckKey(rawStr) ? await prisma.deck.findFirst({ where: { id: rawStr, userId }, select: { id: true } }) : null;
  const issues = ownDeck
    ? (await deckFormatIssues(ownDeck.id)).issues
    : (() => {
        const list = resolved.build();
        return formatIssues([...list.main, ...list.resources].map((c) => ({ code: c.code, name: c.nameEn, cardType: c.cardType })), rule);
      })();
  return issues.length ? `${formatIssuesMessage(issues, rule)} A ranqueada só aceita deck no formato atual.` : null;
}

/* Ranqueada (server/rankedRating.ts): ranking público por temporada e o rating da própria conta. */
app.get("/api/ranked/leaderboard", async (req, res) => {
  setPublicCache(res, 30, 120);
  const current = (await loadFormatRule()).seasonCode ?? OPEN_SEASON;
  const asked = typeof req.query.season === "string" && req.query.season.trim() ? req.query.season.trim().toUpperCase() : "CURRENT";
  const seasonCode = asked === "CURRENT" ? current : asked;
  const [rows, seasons] = await Promise.all([
    prisma.playerRating.findMany({
      where: { seasonCode, games: { gt: 0 } },
      orderBy: [{ rating: "desc" }, { games: "desc" }, { updatedAt: "asc" }],
      take: 100,
    }),
    prisma.playerRating.findMany({ distinct: ["seasonCode"], select: { seasonCode: true }, orderBy: { seasonCode: "desc" } }),
  ]);
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) }, isActive: true },
    select: { id: true, username: true, displayName: true, avatarUrl: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  const entries = rows
    .filter((r) => byId.has(r.userId))
    .map((r, i) => ({
      rank: i + 1,
      user: byId.get(r.userId)!,
      rating: r.rating,
      peak: r.peak,
      games: r.games,
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
    }));
  const seasonCodes = [...new Set([current, ...seasons.map((s) => s.seasonCode)])];
  res.json({ seasonCode, currentSeasonCode: current, seasonCodes, entries });
});

// "+N/−N" do fim da partida: só quem jogou vê; `result: null` = ainda não contou (a tela pergunta de novo)
app.get("/api/ranked/matches/:matchId", authRequired, async (req: RequestWithUser, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ result: await rankedMatchSummary(prisma, String(req.params.matchId), req.user!.userId) });
});

app.get("/api/ranked/me", authRequired, async (req: RequestWithUser, res) => {
  const seasonCode = (await loadFormatRule()).seasonCode ?? OPEN_SEASON;
  const row = await prisma.playerRating.findUnique({ where: { userId_seasonCode: { userId: req.user!.userId, seasonCode } } });
  let previous: number | null = null;
  if (!row) {
    const last = await prisma.playerRating.findFirst({ where: { userId: req.user!.userId, seasonCode: { not: seasonCode } }, orderBy: { updatedAt: "desc" }, select: { rating: true } });
    previous = last?.rating ?? null;
  }
  const rank = row && row.games > 0 ? (await prisma.playerRating.count({ where: { seasonCode, games: { gt: 0 }, rating: { gt: row.rating } } })) + 1 : null;
  res.json({
    seasonCode,
    rating: row?.rating ?? seasonStartRating(previous),
    peak: row?.peak ?? null,
    games: row?.games ?? 0,
    wins: row?.wins ?? 0,
    losses: row?.losses ?? 0,
    draws: row?.draws ?? 0,
    rank,
    provisional: (row?.games ?? 0) < PROVISIONAL_GAMES,
  });
});

/**
 * Lista os decks salvos do usuário JÁ com o veredito de cobertura do
 * simulador (docs/debates 2026-09-14) — a tela de escolha de deck usa isto
 * pra pintar cada linha de verde (jogável) ou vermelho (tem carta sem
 * cobertura), sem precisar tentar entrar na fila só pra descobrir.
 */
app.get("/api/simulator/my-decks", authRequired, async (req: RequestWithUser, res) => {
  const decks = await prisma.deck.findMany({
    where: { userId: req.user!.userId },
    include: { items: { include: { card: true } } },
    orderBy: [{ updatedAt: "desc" }],
  });
  res.json(
    decks.map((deck) => {
      const coverage = checkUserDeckSimulatorCoverage(deck);
      // Partida livre contra o bot: só a cobertura de cartas importa, não a contagem 50+10.
      const freeCoverage = coverage.valid ? coverage : checkUserDeckSimulatorCoverage(deck, { allowAnySize: true });
      return {
        id: deck.id,
        name: deck.name,
        format: deck.format,
        simulatorValid: coverage.valid,
        freeTestValid: freeCoverage.valid,
        mainCount: freeCoverage.list?.main.length ?? null,
        unplayableCards: coverage.unplayableCards,
        reason: coverage.reason ?? null,
      };
    }),
  );
});

app.post("/api/simulator/queue/leave", authRequired, (req: RequestWithUser, res) => {
  leaveQueue(req.user!.userId);
  res.json({ ok: true });
});

app.get("/api/simulator/queue/status", authRequired, (req: RequestWithUser, res) => {
  res.json(queueStatusFor(req.user!.userId));
});

// --- Modo treino solo contra o bot heurístico (docs/44 Fase 2 §4.2 / §10.2). ---
// O jogador entra no assento A, o bot no B (`seats.B.bot`). O web server NUNCA
// roda a policy do bot: quando a vez cai no assento do bot, o `matchStore`
// enfileira um `SimulatorBotTurn` que o worker (`services/sim-bot/`) processa,
// aplicando cada ação de volta por `POST /matches/:id/actions`.

app.post("/api/simulator/training/new", authRequired, async (req: RequestWithUser, res) => {
  const body = req.body as {
    deckId?: unknown;
    playerDeckId?: unknown;
    botDeckId?: unknown;
    level?: unknown;
    persona?: unknown;
    freeDeck?: unknown;
  };
  // Partida livre de teste: decks do jogador sem conferência de 50+10 cartas (a cobertura de motor continua valendo).
  const freeDeck = body.freeDeck === true;

  const rawPlayerId = String(body.playerDeckId || body.deckId || "").trim();
  const rawBotId = String(body.botDeckId || rawPlayerId).trim();

  try {
    const resolveDeckForTraining = async (id: string) => {
      const upper = id.toUpperCase();
      if (isValidatedDeck(upper)) {
        return { key: upper, list: VALIDATED_DECKS[upper].build() };
      }
      // GD01 (docs/debates 2026-09-13/14) — liberado em TODAS as modalidades,
      // incluindo Treino Solo/Amistoso (ver `SIMULATOR_DECKS` acima, sem
      // kill-switch desde 2026-09-14).
      if (GD01_TEST_DECKS[upper]) {
        return { key: upper, list: GD01_TEST_DECKS[upper].build() };
      }
      // Decks meta da época GD02 + ST06 (receitas oficiais) — benchmark do bot e treino.
      if (Object.hasOwn(META_DECKS_GD02_ERA, upper)) {
        return { key: upper, list: META_DECKS_GD02_ERA[upper].build() };
      }
      // Decks do fechamento do GD03 / GD04 / ST09 / GD05 (os mesmos do fuzz e do golden).
      if (Object.hasOwn(GD03_TEST_DECKS, upper)) {
        return { key: upper, list: GD03_TEST_DECKS[upper].build() };
      }
      if (Object.hasOwn(GD04_TEST_DECKS, upper)) {
        return { key: upper, list: GD04_TEST_DECKS[upper].build() };
      }
      if (Object.hasOwn(ST09_DECKS, upper)) {
        return { key: upper, list: ST09_DECKS[upper].build() };
      }
      if (Object.hasOwn(GD05_DECKS, upper)) {
        return { key: upper, list: GD05_DECKS[upper].build() };
      }
      if (Object.hasOwn(ST10_TEST_DECKS, upper)) {
        return { key: upper, list: ST10_TEST_DECKS[upper].build() };
      }
      if (Object.hasOwn(EB01_TEST_DECKS, upper)) {
        return { key: upper, list: EB01_TEST_DECKS[upper].build() };
      }
      if (Object.hasOwn(ST11_TO_14_DECKS, upper)) {
        return { key: upper, list: ST11_TO_14_DECKS[upper].build() };
      }
      if (Object.hasOwn(GD06_TEST_DECKS, upper)) {
        return { key: upper, list: GD06_TEST_DECKS[upper].build() };
      }
      // Os 2 decks "Test ver." — fixos no modo contra o bot
      if (Object.hasOwn(TEST_VER_DECKS, upper)) {
        return { key: upper, list: TEST_VER_DECKS[upper].build() };
      }
      // Busca deck do usuário no banco
      const dbDeck = await prisma.deck.findFirst({
        where: { id, userId: req.user!.userId },
        include: { items: { include: { card: true } } },
      });
      if (!dbDeck) {
        throw new TrainingMatchError(
          `Deck "${id}" não encontrado no seu perfil nem entre os starters (${[...Object.keys(VALIDATED_DECKS), ...Object.keys(GD01_TEST_DECKS), ...Object.keys(META_DECKS_GD02_ERA), ...Object.keys(GD03_TEST_DECKS), ...Object.keys(GD04_TEST_DECKS), ...Object.keys(ST09_DECKS), ...Object.keys(GD05_DECKS), ...Object.keys(ST10_TEST_DECKS), ...Object.keys(EB01_TEST_DECKS), ...Object.keys(ST11_TO_14_DECKS), ...Object.keys(GD06_TEST_DECKS), ...Object.keys(TEST_VER_DECKS)].sort().join(", ")}).`,
        );
      }
      const list = buildDeckListFromUserDeck(dbDeck, { allowAnySize: freeDeck });
      return { key: dbDeck.name, list };
    };

    const resolvedA = await resolveDeckForTraining(rawPlayerId);
    const resolvedB = rawBotId === rawPlayerId ? resolvedA : await resolveDeckForTraining(rawBotId);

    // Gate de segurança (docs/debates 2026-09-13 — achado do Claude): cobre
    // TANTO os decks fixos quanto um deck do PRÓPRIO jogador vindo do banco
    // (`buildDeckListFromUserDeck`) — o caminho real de ataque, já que o
    // deckbuilder não sabe nada de cobertura de motor.
    for (const resolved of new Set([resolvedA, resolvedB])) {
      const validation = validateDeckPayload(resolved.list);
      if (!validation.valid) {
        throw new TrainingMatchError(
          `Deck "${resolved.key}" tem carta(s) sem cobertura no motor: ${validation.unplayableCards.join(", ")}.`,
        );
      }
    }

    // Zero System sem deck do bot escolhido: counter do deck do jogador (spec
    // bot-zero-system-forte). Todo deck do pool já é legal e coberto pelo motor;
    // o gate abaixo confere mesmo assim.
    const counter = resolveZeroCounter({ level: body.level, botDeckId: body.botDeckId, playerDeck: resolvedA.list, table: ZERO_COUNTER_MATCHUPS });
    const botDeck = counter ? { key: counter.summary.counterDeckId, list: counter.deck } : resolvedB;
    if (counter) {
      const validation = validateDeckPayload(counter.deck);
      if (!validation.valid) {
        throw new TrainingMatchError(`Counter "${counter.summary.counterDeckId}" tem carta(s) sem cobertura no motor: ${validation.unplayableCards.join(", ")}.`);
      }
    }

    const { matchId } = createTrainingMatch({
      playerDeckId: resolvedA.key,
      botDeckId: botDeck.key,
      playerDeckList: resolvedA.list,
      botDeckList: botDeck.list,
      level: body.level,
      persona: body.persona,
      botCounter: counter?.summary,
      human: { userId: req.user!.userId, displayName: req.user!.username },
      freeDeck,
    });
    // a lista do counter NÃO vai aqui — só no fim da partida (`botDeckList` da view)
    res.status(201).json({
      matchId,
      counterDeck: counter
        ? { persona: counter.summary.persona, archetype: counter.summary.archetype, fallback: counter.summary.fallback }
        : undefined,
    });
  } catch (err) {
    if (err instanceof TrainingMatchError || err instanceof UserDeckSimulatorError) {
      return res.status(err.status).json({ error: err.message });
    }
    throw err;
  }
});

app.get("/api/simulator/training/:matchId", authRequired, async (req: RequestWithUser, res) => {
  await loadMatch(String(req.params.matchId)); // re-hidrata do banco se a partida esfriou (docs/23)
  const match = getMatch(String(req.params.matchId));
  if (!match) return res.status(404).json({ error: "Partida de treino não encontrada." });
  const seat = seatFor(match, req.user!.userId);
  if (!seat) return res.status(403).json({ error: "Você não é jogador desta partida de treino." });
  res.json({ seated: true, ...matchViewFor(match, seat) });
});

// --- Zero System — Telemetria Tática Multimodal (docs/55, Fase 3) ---

app.get("/api/simulator/matches/:id/zero-terminal", authRequired, async (req: RequestWithUser, res) => {
  await loadMatch(String(req.params.id));
  const match = getMatch(String(req.params.id));
  if (!match) return res.status(404).json({ error: "Partida não encontrada." });
  const seat = seatFor(match, req.user!.userId);
  if (!seat) return res.status(403).json({ error: "Você não é jogador desta partida." });
  const persona = req.query.persona as any;
  const analysis = await getTacticalTelemetry(match.id, seat, { persona });
  res.json(analysis);
});

app.post("/api/simulator/zero-terminal/analyze", authRequired, async (req: RequestWithUser, res) => {
  const { matchId, persona, forceDeterministic } = req.body ?? {};
  if (!matchId) return res.status(400).json({ error: "matchId é obrigatório." });
  await loadMatch(String(matchId));
  const match = getMatch(String(matchId));
  if (!match) return res.status(404).json({ error: "Partida não encontrada." });
  const seat = seatFor(match, req.user!.userId);
  if (!seat) return res.status(403).json({ error: "Você não é jogador desta partida." });
  const analysis = await getTacticalTelemetry(match.id, seat, { persona, forceDeterministic });
  res.json(analysis);
});

app.post("/api/simulator/zero/deck/analyze", authRequired, async (req: RequestWithUser, res) => {
  const { cards } = req.body ?? {};
  if (!cards || !Array.isArray(cards)) {
    return res.status(400).json({ error: "O campo 'cards' (array) é obrigatório." });
  }
  try {
    const analysis = analyzeDeckConsistency(cards);
    return res.json(analysis);
  } catch (err: any) {
    return sendServerError(res, err, "Falha ao analisar consistência do deck no Zero Copilot.");
  }
});

// cada pergunta pode virar uma chamada paga de IA: teto por conta, não por IP
const zeroChatRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 12,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => (req as RequestWithUser).user?.userId ?? "sem-conta",
  message: { error: "Muitas perguntas seguidas. Espere um minuto e tente de novo." },
});
const ZERO_CHAT_MAX_CHARS = 600;

app.post("/api/simulator/zero/chat", authRequired, zeroChatRateLimit, async (req: RequestWithUser, res) => {
  const { message, persona, forceDeterministic } = req.body ?? {};
  if (!message || typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "O campo 'message' (string) é obrigatório." });
  }
  try {
    const response = await consultZeroTerminalRAG({
      message: message.trim().slice(0, ZERO_CHAT_MAX_CHARS),
      persona,
      forceDeterministic,
    });
    return res.json(response);
  } catch (err: any) {
    return sendServerError(res, err, "Falha ao processar consulta no Zero Terminal.");
  }
});

// Terminal 3 (docs/54 §4 "Zero Foresight") -- simulador Monte Carlo de 10.000 iterações
// que projeta Tier Shift do metagame. `scenario.presenceDeltas` permite testar "e se a
// presença de X mudar Y%?" (ver zeroForesightService.ts). Resultado cacheado em memória
// (10min) porque a simulação só muda quando novos torneios/eventos entram no banco.
app.post("/api/simulator/zero/foresight/simulate", authRequired, async (req: RequestWithUser, res) => {
  const { seasonId: seasonParamRaw, setId, scenario, iterations } = req.body ?? {};
  const seasonParam = typeof seasonParamRaw === "string" && seasonParamRaw ? seasonParamRaw : "current";
  const resolved = await resolveSeasonFilter(seasonParam);
  if (!resolved) return res.status(404).json({ error: "Temporada não encontrada." });

  const presenceDeltas = scenario?.presenceDeltas && typeof scenario.presenceDeltas === "object" ? scenario.presenceDeltas : undefined;
  try {
    const report = await runZeroForesightSimulationCached(prisma, {
      seasonId: resolved.seasonId,
      setId: typeof setId === "string" && setId ? setId : null,
      scenario: presenceDeltas ? { presenceDeltas } : null,
      iterations: typeof iterations === "number" ? iterations : undefined,
    });
    return res.json({ season: resolved.season, ...report });
  } catch (err: any) {
    return sendServerError(res, err, "Falha ao rodar a simulação Zero Foresight.");
  }
});

// --- Partida em andamento — qualquer usuário logado que já ocupa um assento nela. ---

app.get("/api/simulator/matches/:id", authRequired, async (req: RequestWithUser, res) => {
  await loadMatch(String(req.params.id)); // re-hidrata do banco se a partida esfriou (docs/23)
  const match = getMatch(String(req.params.id));
  if (!match) return res.status(404).json({ error: "Partida não encontrada." });
  const seat = seatFor(match, req.user!.userId);
  if (!seat) return res.json({ seated: false, ...matchSummary(match) });
  res.json({ seated: true, ...matchViewFor(match, seat) });
});

app.post("/api/simulator/matches/:id/actions", authRequired, async (req: RequestWithUser, res) => {
  const action = req.body as PlayerAction;
  if (!action || typeof action !== "object" || typeof action.kind !== "string") {
    return res.status(400).json({ error: "Ação inválida." });
  }
  try {
    await loadMatch(String(req.params.id));
    const match = applyAction(String(req.params.id), req.user!.userId, action);
    const seat = seatFor(match, req.user!.userId)!;
    res.json(matchViewFor(match, seat));
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// Fase de Sideboard entre jogos em partidas Bo3 (docs/54, docs/55)
app.post("/api/simulator/matches/:id/sideboard", authRequired, async (req: RequestWithUser, res) => {
  const swapsPayload = req.body?.swaps ?? req.body;
  const swaps = swapsPayload && (Array.isArray(swapsPayload.mainOut) || Array.isArray(swapsPayload.sideIn))
    ? {
        mainOut: Array.isArray(swapsPayload.mainOut) ? (swapsPayload.mainOut as string[]) : [],
        sideIn: Array.isArray(swapsPayload.sideIn) ? (swapsPayload.sideIn as string[]) : [],
      }
    : undefined;

  try {
    await loadMatch(String(req.params.id));
    const match = submitSideboard(String(req.params.id), req.user!.userId, swaps);
    const seat = seatFor(match, req.user!.userId)!;
    res.json(matchViewFor(match, seat));
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// Heartbeat de presença — o cliente chama isso periodicamente enquanto a aba está visível
// (ver SimulatorSandboxPage.tsx). Alimenta o W.O. por abandono (matchStore.claimAbandonWin).
app.post("/api/simulator/matches/:id/ping", authRequired, async (req: RequestWithUser, res) => {
  try {
    await loadMatch(String(req.params.id));
    const match = touchPresence(String(req.params.id), req.user!.userId);
    const seat = seatFor(match, req.user!.userId)!;
    res.json(matchViewFor(match, seat));
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// Bug report in-game (docs/44 Fase 3 §5.1) — congela o GameState completo
// (repro) + battleLog + cartas em jogo num `SimulatorBugReport` e dispara o
// `repository_dispatch` da triagem. Só jogador logado (guest de F5 não passa);
// rate-limit de 5/h por reporterId (in-memory, basta nesta fase). Devolve o
// `shortCode` ("BUG-XXXXXX") que o jogador acompanha.
const bugReportRateLimiter = createBugReportRateLimiter();

app.post("/api/simulator/matches/:id/report", authRequired, async (req: RequestWithUser, res) => {
  const user = req.user as (AuthPayload & { guest?: boolean }) | undefined;
  if (!canSubmitBugReport(user)) {
    return res.status(403).json({ error: "Só jogadores logados podem reportar uma situação." });
  }
  const reporterId = user!.userId;
  const body = req.body as {
    note?: unknown;
    screenshotBase64?: unknown;
    snapshot?: unknown;
  };
  const note = typeof body?.note === "string" ? body.note.slice(0, 4000) : undefined;
  const screenshotBase64 = typeof body?.screenshotBase64 === "string" ? body.screenshotBase64 : undefined;
  const clientSnapshot = body?.snapshot && typeof body.snapshot === "object" ? (body.snapshot as Record<string, unknown>) : undefined;

  if (bugReportRateLimiter.isLimited(reporterId)) {
    return res.status(429).json({ error: "Você já enviou vários relatos na última hora. Tente novamente mais tarde." });
  }

  try {
    const match = await loadMatch(String(req.params.id));
    if (!match) {
      return res.status(404).json({ error: "Partida não encontrada." });
    }
    const result = await reportSituation(String(req.params.id), reporterId, note);
    bugReportRateLimiter.record(reporterId);

    const seat = seatFor(match, reporterId) ?? "A";
    const view = viewStateFor(match.state, seat);
    const battleLog = buildBattleLog(view);
    const cardsInvolved = collectCardsInvolved(match.state);

    // Grava o relato em `bug-reports/` (pasta única) até o bug ser corrigido; ver `POST /api/simulator/bug-reports/:shortCode/resolve`.
    void saveBugReportToDisk({
      shortCode: result.shortCode,
      matchId: String(req.params.id),
      reporterId,
      seat,
      note,
      engineVersion: match.state.engineVersion ?? "dev",
      gameState: match.state,
      battleLog,
      cardsInvolved,
      screenshotBase64,
      clientSnapshot: clientSnapshot as any,
    }).catch((diskErr) => {
      console.warn(`[SIMULADOR][BUG-REPORT ${result.shortCode}] Falha ao salvar no disco:`, diskErr);
    });

    res.json(result);
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// Leitura dos bug reports — consumida pelos agentes de triagem/fix (docs/44
// Fase 3, Wave 3). ADMIN-only por enquanto (a Wave 3 usa um token de serviço
// com role ADMIN). `?status=` filtra; sem `shortCode` devolve a lista enxuta.
app.get("/api/simulator/bug-reports", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const take = Math.min(Number(req.query.limit) || 50, 200);
  const rows = await prisma.simulatorBugReport.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      shortCode: true,
      matchId: true,
      reporterId: true,
      seat: true,
      note: true,
      engineVersion: true,
      cardsInvolved: true,
      status: true,
      prUrl: true,
      createdAt: true,
    },
  });
  res.json(rows);
});

app.get("/api/simulator/bug-reports/:shortCode", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const row = await prisma.simulatorBugReport.findUnique({ where: { shortCode: String(req.params.shortCode) } });
  if (!row) return res.status(404).json({ error: "Bug report não encontrado." });
  res.json(row);
});

// Bug corrigido: marca `status = "fixed"` e apaga a pasta do relato em `bug-reports/` (o registro no banco fica para histórico).
app.post("/api/simulator/bug-reports/:shortCode/resolve", authRequired, roleRequired([UserRole.ADMIN]), async (req, res) => {
  const shortCode = String(req.params.shortCode).toUpperCase();
  const row = await prisma.simulatorBugReport.findUnique({ where: { shortCode }, select: { id: true } });
  if (!row) return res.status(404).json({ error: "Bug report não encontrado." });
  await prisma.simulatorBugReport.update({ where: { shortCode }, data: { status: "fixed" } });
  const removedFromDisk = await removeBugReportFromDisk(shortCode);
  res.json({ shortCode, status: "fixed", removedFromDisk });
});

// Status de cartas para o simulador ("apta" / "em revisão" / "fora do simulador")
app.use(cardStatusRouter);

// Telemetria e estatísticas analíticas de metagame geradas a partir das partidas do Simulador
app.get("/api/simulator/stats/meta", async (req, res) => {
  try {
    const mode = req.query.mode as "casual" | "ranked" | "training" | "all" | undefined;
    const minTurns = req.query.minTurns ? Number(req.query.minTurns) : 3;
    const stats = await computeSimulatorMetaStats(prisma, { mode, minTurns });
    res.json(stats);
  } catch (err) {
    console.error("[SIMULADOR] falha ao computar estatísticas de meta:", err);
    res.status(500).json({ error: "Falha ao computar estatísticas do simulador." });
  }
});

// Estatísticas de frequência de uso e taxa de vitória por carta jogada no Simulador
app.get("/api/simulator/stats/cards", async (req, res) => {
  try {
    const limit = req.query.limit ? Math.min(2000, Number(req.query.limit)) : 1000;
    const stats = await computeSimulatorCardStats(prisma, limit);
    res.json(stats);
  } catch (err) {
    console.error("[SIMULADOR] falha ao computar estatísticas de cartas:", err);
    res.status(500).json({ error: "Falha ao computar estatísticas de cartas." });
  }
});

// Liga/desliga o auto-pass de Action Step do assento do usuário (docs/19, Sessão 2).
app.post("/api/simulator/matches/:id/auto-pass", authRequired, async (req: RequestWithUser, res) => {
  const value = (req.body as { value?: unknown })?.value;
  if (typeof value !== "boolean") return res.status(400).json({ error: "`value` precisa ser booleano." });
  try {
    await loadMatch(String(req.params.id));
    const match = setAutoPass(String(req.params.id), req.user!.userId, value);
    const seat = seatFor(match, req.user!.userId)!;
    res.json(matchViewFor(match, seat));
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// Ritmo da cena do assento do usuário (menu "Ritmo dos efeitos") — spec simulador-cadencia-de-mesa.
app.post("/api/simulator/matches/:id/scene-pace", authRequired, async (req: RequestWithUser, res) => {
  const { value, speed } = (req.body ?? {}) as { value?: unknown; speed?: unknown };
  if (!isScenePace(value)) return res.status(400).json({ error: "`value` precisa ser cinematic, normal ou classic." });
  // velocidade de animação do menu (0,75× a 2×); fora disso é ignorada
  const animSpeed = typeof speed === "number" && speed >= 0.5 && speed <= 3 ? speed : undefined;
  try {
    await loadMatch(String(req.params.id));
    const match = setScenePace(String(req.params.id), req.user!.userId, value, animSpeed);
    const seat = seatFor(match, req.user!.userId)!;
    res.json(matchViewFor(match, seat));
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

app.post("/api/simulator/matches/:id/claim-abandon-win", authRequired, async (req: RequestWithUser, res) => {
  try {
    await loadMatch(String(req.params.id));
    const match = claimAbandonWin(String(req.params.id), req.user!.userId);
    const seat = seatFor(match, req.user!.userId)!;
    res.json(matchViewFor(match, seat));
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// "Sair da partida" -> desistência imediata (concede a vitória ao oponente). Ver matchStore.resignMatch.
app.post("/api/simulator/matches/:id/resign", authRequired, async (req: RequestWithUser, res) => {
  try {
    await loadMatch(String(req.params.id));
    const match = resignMatch(String(req.params.id), req.user!.userId);
    const seat = seatFor(match, req.user!.userId)!;
    res.json(matchViewFor(match, seat));
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// --- Depuração/admin: criar ou entrar numa partida específica manualmente (fora da fila). ---

app.get("/api/simulator/matches", authRequired, hosterRequired, (_req, res) => {
  res.json(listMatches().map((m) => matchSummary(m)));
});

app.post("/api/simulator/matches", authRequired, hosterRequired, (req: RequestWithUser, res) => {
  const body = req.body as { deckA?: string; deckB?: string; firstPlayer?: PlayerId; seed?: number };
  const deckA = resolveDeckKey(body.deckA || "ST01");
  const deckB = resolveDeckKey(body.deckB || "ST02");
  if (!deckA || !deckB) {
    return res.status(400).json({ error: `Deck inválido — use um de: ${Object.keys(SIMULATOR_DECKS).join(", ")}.` });
  }
  const deckAList = deckA.build();
  const deckBList = deckB.build();
  for (const [key, list] of [[deckA.key, deckAList], [deckB.key, deckBList]] as const) {
    const validation = validateDeckPayload(list);
    if (!validation.valid) {
      return res.status(400).json({ error: `Deck "${key}" tem carta(s) sem cobertura no motor: ${validation.unplayableCards.join(", ")}.` });
    }
  }
  const match = createMatch({
    deckA: deckAList,
    deckB: deckBList,
    firstPlayer: body.firstPlayer === "B" ? "B" : "A",
    seed: typeof body.seed === "number" ? body.seed : undefined,
  });
  match.deckKeys = { A: deckA.key, B: deckB.key };
  res.status(201).json(matchSummary(match));
});

app.post("/api/simulator/matches/:id/join", authRequired, hosterRequired, (req: RequestWithUser, res) => {
  const body = req.body as { seat?: PlayerId };
  if (body.seat !== "A" && body.seat !== "B") return res.status(400).json({ error: "seat precisa ser 'A' ou 'B'." });
  try {
    const match = joinMatch(String(req.params.id), body.seat, { userId: req.user!.userId, displayName: req.user!.username });
    const seat = seatFor(match, req.user!.userId)!;
    res.json({ seated: true, ...matchViewFor(match, seat) });
  } catch (err) {
    if (err instanceof MatchError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// ---------------------------------------------------------------------------------------------
// HTML das páginas do site com metadados próprios e 404 de verdade (server/routes/htmlPages.ts). Só chega
// aqui o que o nginx encaminha em `location @app_html` (caminhos que não são arquivo do build).
// endereço curto dos posts do Instagram (anaheimhub.com/ig/<slug>) → artigo com UTM; antes das páginas HTML
registerInstagramLinkRoutes(app, prisma);

const webDistDir = process.env.WEB_DIST_DIR || path.resolve(process.cwd(), "dist");
registerHtmlPages(app, {
  distDir: webDistDir,
  loaders: createHtmlDetailLoaders(prisma),
  bodyFor: createHtmlBodyLoader(prisma),
  // além das páginas fixas: artigos e torneios mais recentes (os mais visitados vindos do Instagram/Facebook)
  warmPaths: async () => {
    const [posts, tournaments] = await Promise.all([
      prisma.post.findMany({ where: { status: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, take: 15, select: { slug: true } }),
      prisma.tournament.findMany({ where: { isActive: true }, orderBy: { dateStart: "desc" }, take: 5, select: { id: true } }),
    ]);
    return [...posts.map((p) => `/articles/${p.slug}`), ...tournaments.map((t) => `/torneios/${t.id}`)];
  },
});

// sitemap.xml regravado com o servidor no ar (o do deploy envelhece): artigo publicado entra com lastmod novo em ~30 s
const sitemapRefresher = createSitemapRefresher({
  distDir: webDistDir,
  build: async () => renderSitemap(await sitemapEntries(prisma, () => getVedaIndex(prisma))),
});
onPublicContentChanged(() => sitemapRefresher.request());
if (IS_PRODUCTION) sitemapRefresher.start();

app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  captureServerError(error, `${req.method} ${req.path}`);
  res.status(500).json({ error: "Erro interno da API." });
});

async function boot() {
  // docs/44 §8.4 — `GameState.engineVersion` (setup.ts `resolveEngineVersion`) lê
  // `process.env.ENGINE_SHA`. Env (ENGINE_SHA / RENDER_GIT_COMMIT) → git sha curto → "dev".
  const envSha = engineShaFromEnv(process.env);
  if (envSha) {
    process.env.ENGINE_SHA = envSha;
  } else {
    try {
      const { execSync } = await import("node:child_process");
      process.env.ENGINE_SHA = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim() || "dev";
    } catch (err) {
      console.warn("[boot] versão do motor indisponível (sem ENGINE_SHA/RENDER_GIT_COMMIT nem git) — usando 'dev'", err);
      process.env.ENGINE_SHA = "dev";
    }
  }
  await initServerErrorMonitoring();
  try {
    await ensureAdminSeed();
  } catch (error: any) {
    // Schema realmente fora de sincronia com o banco é fatal de verdade — servir tráfego
    // nesse estado só geraria erro 500 em cascata em qualquer rota, então aí sim vale
    // derrubar o processo cedo com uma mensagem clara, sem chamar app.listen().
    if (error?.code === "P2022" || error?.code === "P2021") {
      console.error("Falha ao iniciar API: o schema do banco está defasado em relação ao prisma/schema.prisma.");
      console.error("Use `pnpm dev:api` para sincronizar automaticamente ou rode `pnpm prisma:push` antes do modo raw.");
      await prisma.$disconnect();
      process.exit(1);
    }
    // Qualquer outra falha no bootstrap opcional do admin seed (ex.: um erro transitório
    // de conexão) não deve derrubar a API inteira — só loga e segue pro app.listen() abaixo.
    // Antes, qualquer rejeição aqui impedia o app.listen() de rodar, deixando a API inteira
    // fora do ar (nenhum request chegava a receber resposta) sem nenhum sinal claro do motivo.
    console.error("Aviso: ensureAdminSeed falhou, API vai subir mesmo assim.", error);
  }
  // docs/46 — MCP sobre HTTP (Streamable HTTP, stateless) atrás de `authRequired`.
  // Guard por env: só monta `POST /mcp` quando `MCP_HTTP_ENABLED === "true"`
  // (default: desligado). Montagem defensiva — qualquer falha aqui só loga e a
  // API sobe normalmente sem a rota. Sem a env e sem auth, `/mcp` não existe.
  if (process.env.MCP_HTTP_ENABLED === "true") {
    try {
      const { attachMcpHttp } = await import("../scripts/mcp-gundam/mcp.mjs");
      await attachMcpHttp(app, { middleware: [authRequired] });
      console.log("MCP HTTP habilitado em POST /mcp (atrás de authRequired).");
    } catch (error) {
      console.error("Aviso: falha ao montar MCP HTTP em /mcp — API sobe sem ele.", error);
    }
  }

  // Socket.io do simulador (Frente 5 / docs/39) — no MESMO HTTP server do Express,
  // ao lado do SSE que continua funcionando. Contrato de eventos: docs/39 §2.2.
  const httpServer = createServer(app);
  attachSimulatorSocket(httpServer, {
    jwtSecret: JWT_SECRET,
    resolveSession: (payload) => resolveSession(payload as AuthPayload),
    allowedOrigins,
    resolveDeck: resolveOnlineSimulatorDeck,
    rankedDeckProblem,
  });
  // Arena Multiplayer 4P (Fase 3 / Terminal 2) — path dedicado, ao lado do socket 1v1 acima.
  attachSimulatorArena4pSocket(httpServer, {
    jwtSecret: JWT_SECRET,
    resolveSession: (payload) => resolveSession(payload as AuthPayload),
    allowedOrigins,
    resolveDeck: resolveOnlineSimulatorDeck,
  });
  // Rede Social & Chat P2P em tempo real (path /social.io)
  attachSocialSocket(httpServer, {
    jwtSecret: JWT_SECRET,
    resolveSession: (payload) => resolveSession(payload as AuthPayload),
    allowedOrigins,
    prisma,
    resolveDeck: resolveOnlineSimulatorDeck,
  });
  // em produção só aceita conexão de dentro da VPS (o nginx fala com a API por 127.0.0.1); API_HOST sobrescreve
  const host = process.env.API_HOST || (IS_PRODUCTION ? "127.0.0.1" : undefined);
  const onListening = () => console.log(`API pronta em http://${host ?? "localhost"}:${PORT} (HTTP + WebSocket)`);
  if (host) httpServer.listen(PORT, host, onListening);
  else httpServer.listen(PORT, onListening);
  // linhas de `SimulatorMatch` que ninguém mais vai abrir (terminadas / abandonadas) — no boot e a cada 6 h
  const purgeMatches = async () => {
    const count = await purgeStaleSimulatorMatches(prisma.simulatorMatch);
    if (count > 0) console.log(`[simulator] ${count} partida(s) antiga(s) removida(s) do banco`);
  };
  void purgeMatches();
  setInterval(() => void purgeMatches(), SIMULATOR_MATCH_PURGE_INTERVAL_MS).unref();
  // agenda do Instagram (seg/qua/sex), só com SOCIAL_SCHEDULER_ENABLED=true
  if (process.env.SOCIAL_SCHEDULER_ENABLED === "true") {
    void import("./services/socialScheduler.ts").then(({ startSocialScheduler }) => startSocialScheduler(prisma));
  }
  // Discord: /carta no servidor e cargos de quem conectou a conta (só com o bot configurado)
  void import("./services/discordRoles.ts")
    .then(({ startDiscordServerTasks }) => startDiscordServerTasks(prisma))
    .catch((err) => console.error("[discord] não deu para iniciar:", err instanceof Error ? err.message : err));
  // spoilers do canal seguido do Discord → catálogo (prévia) + artigo + carrossel/stories, só com SPOILER_CAPTURE_ENABLED=true
  if (process.env.SPOILER_CAPTURE_ENABLED === "true") {
    void import("./services/spoilerService.ts")
      .then(({ startSpoilerWatcher }) => startSpoilerWatcher(prisma))
      .catch((err) => console.error("[spoilers] não deu para iniciar:", err instanceof Error ? err.message : err));
  }
}

boot();
