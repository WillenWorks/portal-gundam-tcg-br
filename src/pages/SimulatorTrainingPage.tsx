/* Simulador — Modo treino solo contra o bot heurístico (docs/44 Fase 2 §4.2).
 *
 * Esta página cuida só da escolha de deck + dificuldade e do "Começar treino":
 * `POST /api/simulator/training/new` cria a partida (jogador no assento A, bot
 * no B) e redireciona pra a MESMA tela de partida das partidas PvP
 * (`/simulador/partida/:matchId`, SimulatorMatchPage). O bot joga sozinho — o
 * worker `services/sim-bot/` processa cada turno dele fora do web server.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Bot, Loader2, Swords, User, ShieldCheck, ArrowLeft, CircleCheck, CircleX } from "lucide-react";

import { api, type SimulatorDeckOption, type SimulatorTrainingLevel } from "@/lib/api";
import { SIMULATOR_DECK_PRESETS, STARTER_DECK_PRESETS, TEST_DECK_PRESETS } from "@/modules/simulator/content/simulatorDeckPresets";
import { useMySimulatorDecks } from "@/modules/simulator/ui/useMySimulatorDecks";
import { SimulatorDeckCoverageNotice } from "@/modules/simulator/ui/SimulatorDeckCoverageNotice";
import { PublicShell } from "@/components/layout/PublicShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSiteLanguage, type Localized } from "@/i18n/siteLanguage";

const LEVELS: { value: SimulatorTrainingLevel; label: Localized; hint: Localized }[] = [
  { value: "facil", label: { pt: "Fácil", en: "Easy" }, hint: { pt: "Joga o básico: deploy simples, ataca só o jogador, sem efeitos nem bloqueio.", en: "Plays the basics: simple deploys, only attacks the player, no effects or blocks." } },
  { value: "normal", label: { pt: "Normal", en: "Normal" }, hint: { pt: "Heurística cheia: forma Link, troca favorável, bloqueia, usa remoção na maior ameaça.", en: "Full heuristics: makes Links, takes good trades, blocks, removes the biggest threat." } },
  { value: "dificil", label: { pt: "Difícil (MCTS)", en: "Hard (MCTS)" }, hint: { pt: "Busca em profundidade com MCTS: simula árvores de cenários futuros para maximizar vitórias.", en: "Deep MCTS search: simulates future game trees to maximize wins." } },
  { value: "zero_system", label: { pt: "Zero System (rede neural)", en: "Zero System (neural net)" }, hint: { pt: "Rede treinada em milhares de partidas e testada no meta atual: lê a posição, deduz o deck do oponente pelas cartas que ele já mostrou e planeja duas jogadas à frente. Com cartas do ST10 ou de coleções ainda não testadas, joga como o Difícil.", en: "Network trained on thousands of games and tested on the current meta: reads the board, infers the opponent's deck from the cards they have shown and plans two moves ahead. With ST10 cards or sets not tested yet, it plays like Hard." } },
];

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function SimulatorTrainingPage() {
  const { tr } = useSiteLanguage();
  const [, navigate] = useLocation();
  const starters = STARTER_DECK_PRESETS;
  const testDecks = TEST_DECK_PRESETS;
  const nonStarterPresets = SIMULATOR_DECK_PRESETS.filter((d) => !d.key.startsWith("ST") && !testDecks.some((t) => t.key === d.key));
  const { decks: myDecks, loading: myDecksLoading } = useMySimulatorDecks();
  const urlDeckParam = new URLSearchParams(window.location.search).get("deck");
  // `?deck=<id>` vem do atalho "Treinar com este deck" do deckbuilder (roteamento por hash: a query fica em location.search).
  const [playerDeckId, setPlayerDeckId] = useState<string>(
    () => urlDeckParam || (starters[0]?.key ?? "ST01"),
  );
  const defaultedFromMyDecksRef = useRef(Boolean(urlDeckParam));

  useEffect(() => {
    if (defaultedFromMyDecksRef.current || myDecksLoading) return;
    defaultedFromMyDecksRef.current = true;
    const firstValid = myDecks.find((d) => d.simulatorValid);
    if (firstValid) {
      setPlayerDeckId(firstValid.id);
    }
  }, [myDecks, myDecksLoading]);

  const [botDeckId, setBotDeckId] = useState<string>("SAME");
  const [level, setLevel] = useState<SimulatorTrainingLevel>("normal");
  const [starting, setStarting] = useState(false);
  // Partida livre: testa decks incompletos ou acima do limite (sem conferir 50+10 cartas).
  const [freeDeck, setFreeDeck] = useState(false);

  const isDeckUsable = (deck: SimulatorDeckOption) => (freeDeck ? (deck.freeTestValid ?? deck.simulatorValid) : deck.simulatorValid);
  const playerOwnDeck = myDecks.find((d) => d.id === playerDeckId);
  const actualBotDeckId = botDeckId === "SAME" ? playerDeckId : botDeckId;
  const botOwnDeck = myDecks.find((d) => d.id === actualBotDeckId);
  const blockedDeck = playerOwnDeck && !isDeckUsable(playerOwnDeck) ? playerOwnDeck : botOwnDeck && !isDeckUsable(botOwnDeck) ? botOwnDeck : null;
  // bloqueado só pela contagem de cartas — a partida livre resolve
  const blockedOnlyBySize = Boolean(blockedDeck && !freeDeck && blockedDeck.freeTestValid);
  const shortDeck = freeDeck ? [playerOwnDeck, botOwnDeck].find((d) => d && typeof d.mainCount === "number" && d.mainCount < 12) : undefined;

  // Reconexão: se o jogador já está numa partida ativa (treino ou não), a
  // própria tela de partida resolve — aqui a gente só oferece começar uma nova.
  useEffect(() => {
    let cancelled = false;
    api
      .getSimulatorQueueStatus()
      .then((status) => {
        if (!cancelled && status.matched && status.matchId) navigate(`/simulador/partida/${status.matchId}`);
      })
      .catch(() => {
        /* sem sessão de simulador ativa — segue na tela de treino */
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const startTraining = async () => {
    if (blockedDeck && blockedOnlyBySize) {
      toast.error(tr(`"${blockedDeck.name}" não tem 50 cartas — marque "Partida livre" para testar assim mesmo.`, `"${blockedDeck.name}" doesn't have 50 cards — tick "Free match" to test it anyway.`));
      return;
    }
    if (blockedDeck) {
      toast.error(tr(`"${blockedDeck.name}" tem carta sem cobertura no simulador — veja o aviso abaixo e troque de deck.`, `"${blockedDeck.name}" has a card the simulator doesn't support — see the notice below and pick another deck.`));
      return;
    }
    setStarting(true);
    try {
      const { matchId } = await api.startSimulatorTraining({
        playerDeckId,
        botDeckId: actualBotDeckId,
        level,
        ...(freeDeck ? { freeDeck: true } : {}),
      });
      navigate(`/simulador/partida/${matchId}`);
    } catch (err) {
      toast.error(errorMessage(err, tr("Não deu pra começar o treino.", "Couldn't start the practice match.")));
      setStarting(false);
    }
  };

  return (
    <PublicShell breadcrumbs={[{ label: tr("Simulador", "Simulator"), href: "/simulador" }, { label: tr("Treinamento no Simulador", "Simulator Training") }]}>
      <div className="relative mx-auto w-full container-ultrawide overflow-hidden rounded-2xl border border-primary/30 bg-slate-950 shadow-[0_0_60px_rgba(6,182,212,0.25)]">
        {/* Imagem de Fundo Cockpit de Treino com Instrumentos de Medição em alta visibilidade */}
        <div className="pointer-events-none absolute inset-0">
          <img loading="lazy" decoding="async"
            src="/images/gundam_training_cockpit.webp"
            alt={tr("Cockpit de Treinamento Gundam com Instrumentos de Medição", "Gundam training cockpit with instruments")}
            className="h-full w-full object-cover object-center opacity-95 brightness-105 contrast-105 transition-opacity duration-500"
          />
          {/* Gradientes sutis apenas no topo e base para harmonização perfeita com a página */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b0f19] via-transparent to-[#0b0f19]/70" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0b0f19]/50 via-transparent to-[#0b0f19]/75" />
          <div className="absolute inset-0 bg-grid-tech opacity-10" />
        </div>

        {/* Conteúdo com o card central */}
        <div className="relative z-10 flex min-h-[740px] lg:min-h-[820px] xl:min-h-[900px] 2xl:min-h-[940px] items-center justify-center p-4 sm:p-6 lg:p-10">
          <div className="w-full max-w-lg">
            <Card className="rounded-xl border-primary/40 bg-slate-950/85 backdrop-blur-md shadow-2xl">
              <CardContent className="space-y-6 p-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs uppercase tracking-[0.24em] text-primary font-semibold">{tr("Simulador · Treino", "Simulator · Practice")}</p>
                    <h1 className="mt-2 font-heading text-4xl uppercase heading-portal">{tr("Treinamento no Simulador", "Simulator Training")}</h1>
                    <p className="mt-3 text-sm leading-7 text-soft">
                      {tr("Treine contra o bot com os seus próprios decks ou com qualquer Starter Deck oficial.", "Practice against the bot with your own decks or any official Starter Deck.")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 rounded-arena border-white/20 hover:bg-white/10"
                    onClick={() => navigate("/simulador")}
                  >
                    <ArrowLeft className="mr-1.5 size-3.5" />
                    {tr("Voltar", "Back")}
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Deck do Jogador */}
                  <div className="space-y-1.5">
                    <label htmlFor="training-player-deck" className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-400 dark:text-slate-400 light:text-slate-600 flex items-center gap-1.5">
                      <User className="size-3 text-primary" />
                      {tr("Seu Deck", "Your Deck")}
                    </label>
                    <Select value={playerDeckId} onValueChange={setPlayerDeckId}>
                      <SelectTrigger
                        id="training-player-deck"
                        className="w-full h-12 border border-white/15 bg-black/40 px-4 py-2.5 text-xs sm:text-sm font-semibold uppercase tracking-[0.12em] text-white dark:text-white light:border-slate-300 light:bg-white light:text-slate-900 focus:border-primary focus:ring-1 focus:ring-primary rounded-md"
                      >
                        <SelectValue placeholder={tr("Selecione seu deck", "Select your deck")} />
                      </SelectTrigger>
                      <SelectContent className="border border-white/15 bg-slate-950/98 text-white dark:bg-slate-950 dark:text-white light:border-slate-300 light:bg-white light:text-slate-900 shadow-2xl z-50">
                        {myDecks.length > 0 && (
                          <SelectGroup>
                            <SelectLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                              {tr("Meus Decks Salvos", "My Saved Decks")}
                            </SelectLabel>
                            {myDecks.map((deck) => (
                              <SelectItem key={deck.id} value={deck.id} className="cursor-pointer py-2 px-3 text-xs uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                                <span className="flex items-center gap-1.5">
                                  {isDeckUsable(deck) ? (
                                    <CircleCheck className="size-3 shrink-0 text-emerald-400" />
                                  ) : (
                                    <CircleX className="size-3 shrink-0 text-red-400" />
                                  )}
                                  {deck.name}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        )}
                        <SelectGroup>
                          <SelectLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                            {tr("Decks de Teste", "Test Decks")}
                          </SelectLabel>
                          {testDecks.map((deck) => (
                            <SelectItem key={deck.key} value={deck.key} className="cursor-pointer py-2 px-3 text-xs uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                              {deck.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                        <SelectGroup>
                          <SelectLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                            {tr("Starter Decks Oficiais", "Official Starter Decks")}
                          </SelectLabel>
                          {starters.map((deck) => (
                            <SelectItem key={deck.key} value={deck.key} className="cursor-pointer py-2 px-3 text-xs uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                              {deck.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Deck do Bot */}
                  <div className="space-y-1.5">
                    <label htmlFor="training-bot-deck" className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-400 dark:text-slate-400 light:text-slate-600 flex items-center gap-1.5">
                      <Bot className="size-3 text-secondary-portal" />
                      {tr("Deck do Bot", "Bot Deck")}
                    </label>
                    <Select value={botDeckId} onValueChange={setBotDeckId}>
                      <SelectTrigger
                        id="training-bot-deck"
                        className="w-full h-12 border border-white/15 bg-black/40 px-4 py-2.5 text-xs sm:text-sm font-semibold uppercase tracking-[0.12em] text-white dark:text-white light:border-slate-300 light:bg-white light:text-slate-900 focus:border-primary focus:ring-1 focus:ring-primary rounded-md"
                      >
                        <SelectValue placeholder={tr("Selecione o deck do bot", "Select the bot's deck")} />
                      </SelectTrigger>
                      <SelectContent className="border border-white/15 bg-slate-950/98 text-white dark:bg-slate-950 dark:text-white light:border-slate-300 light:bg-white light:text-slate-900 shadow-2xl z-50">
                        <SelectItem value="SAME" className="cursor-pointer py-2 px-3 text-xs font-semibold uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                          {tr("Mesmo deck que o seu (Espelho)", "Same deck as yours (Mirror)")}
                        </SelectItem>
                        {myDecks.length > 0 && (
                          <SelectGroup>
                            <SelectLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                              {tr("Meus Decks Salvos", "My Saved Decks")}
                            </SelectLabel>
                            {myDecks.map((deck) => (
                              <SelectItem key={deck.id} value={deck.id} className="cursor-pointer py-2 px-3 text-xs uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                                <span className="flex items-center gap-1.5">
                                  {isDeckUsable(deck) ? (
                                    <CircleCheck className="size-3 shrink-0 text-emerald-400" />
                                  ) : (
                                    <CircleX className="size-3 shrink-0 text-red-400" />
                                  )}
                                  {deck.name}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        )}
                        <SelectGroup>
                          <SelectLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                            {tr("Decks de Teste", "Test Decks")}
                          </SelectLabel>
                          {testDecks.map((deck) => (
                            <SelectItem key={deck.key} value={deck.key} className="cursor-pointer py-2 px-3 text-xs uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                              {deck.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                        <SelectGroup>
                          <SelectLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                            {tr("Starter Decks Oficiais", "Official Starter Decks")}
                          </SelectLabel>
                          {starters.map((deck) => (
                            <SelectItem key={deck.key} value={deck.key} className="cursor-pointer py-2 px-3 text-xs uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                              {deck.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                        {nonStarterPresets.length > 0 && (
                          <SelectGroup>
                            <SelectLabel className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                              {tr("Decks Meta e de Expansão", "Meta & Expansion Decks")}
                            </SelectLabel>
                            {nonStarterPresets.map((deck) => (
                              <SelectItem key={deck.key} value={deck.key} className="cursor-pointer py-2 px-3 text-xs uppercase tracking-wide focus:bg-primary/20 focus:text-primary">
                                {deck.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-3 rounded-md border border-white/10 bg-black/20 p-3 light:border-slate-300 light:bg-slate-100">
                  <input type="checkbox" checked={freeDeck} onChange={(e) => setFreeDeck(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
                  <span className="space-y-0.5">
                    <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-white light:text-slate-900">{tr("Partida livre (teste)", "Free match (test)")}</span>
                    <span className="block text-xs text-muted-portal">
                      {tr(
                        "Não confere a quantidade de cartas (50 no deck principal e 10 de recurso): dá pra testar um deck incompleto ou em construção. Recursos que faltarem são completados automaticamente. A partida não entra nas estatísticas.",
                        "Doesn't check the card count (50 main deck, 10 resources): test an incomplete or in-progress deck. Missing resources are filled in automatically. The match doesn't count towards stats.",
                      )}
                    </span>
                  </span>
                </label>

                {shortDeck ? (
                  <p className="text-xs text-amber-300">
                    {tr(
                      `"${shortDeck.name}" tem ${shortDeck.mainCount} carta(s) no deck principal. A partida começa com 5 na mão e 6 nos escudos, então com menos de 12 você perde por deck vazio na primeira compra.`,
                      `"${shortDeck.name}" has ${shortDeck.mainCount} main deck card(s). The game starts with 5 in hand and 6 shields, so with fewer than 12 you lose by empty deck on your first draw.`,
                    )}
                  </p>
                ) : null}

                {blockedOnlyBySize && blockedDeck ? (
                  <p className="text-xs text-amber-300">
                    {tr(
                      `"${blockedDeck.name}" não tem 50 cartas no deck principal. Marque "Partida livre" para jogar com ele assim mesmo.`,
                      `"${blockedDeck.name}" doesn't have 50 main deck cards. Tick "Free match" to play with it anyway.`,
                    )}
                  </p>
                ) : blockedDeck ? <SimulatorDeckCoverageNotice deck={blockedDeck} /> : null}

                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-400 dark:text-slate-400 light:text-slate-600">{tr("Dificuldade da IA", "AI difficulty")}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {LEVELS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setLevel(option.value)}
                        aria-pressed={level === option.value}
                        className={`rounded-md border px-4 py-3 text-sm font-semibold uppercase tracking-[0.14em] transition-colors ${
                          level === option.value
                            ? "border-primary bg-primary/20 text-primary shadow-sm"
                            : "border-white/10 bg-black/20 text-soft hover:border-primary/40 light:border-slate-300 light:bg-slate-100"
                        }`}
                      >
                        {tr(option.label)}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-portal">{tr(LEVELS.find((option) => option.value === level)?.hint ?? { pt: "", en: "" })}</p>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-arena border-white/20 hover:bg-white/10"
                    onClick={() => navigate("/simulador")}
                  >
                    <ArrowLeft className="mr-2 size-4" />
                    {tr("Voltar ao Simulador", "Back to Simulator")}
                  </Button>
                  <Button
                    className="flex-1 rounded-arena bg-primary text-primary-foreground hover:bg-primary/90"
                    disabled={starting || Boolean(blockedDeck)}
                    onClick={startTraining}
                  >
                    {starting ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Swords className="mr-2 size-4" />}
                    {tr("Começar a partida", "Start match")}
                  </Button>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-portal pt-1 border-t border-white/5">
                  <span className="flex items-center gap-1.5">
                    <Bot className="size-3.5 text-primary" />
                    {tr("Motor server-authoritative", "Server-authoritative engine")}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="size-3.5 text-emerald-400" />
                    {tr("Suporte ST01 + GD01 + Decks do Perfil", "Supports ST01 + GD01 + your decks")}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
