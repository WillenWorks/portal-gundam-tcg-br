/* Design system reminder: Hangar Tático Neo-Militar — landing pública + portal interno modular. */
import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Router, Route, Switch, useLocation, Redirect } from "wouter";
import { applyPageMeta, routeMetaFor, serverMarkedNoindex, HOME_SECTIONS } from "@/lib/pageMeta";
import ErrorBoundary from "@/components/ErrorBoundary";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { FactionProvider } from "@/contexts/FactionContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { SiteLanguageProvider, tr } from "@/i18n/siteLanguage";
import { ConsentBanner } from "@/components/layout/shared/ConsentBanner";
import { LanguageSuggestion } from "@/components/layout/shared/LanguageSuggestion";
import { GlobalLoader } from "@/components/layout/GlobalLoader";
import { SocialQuickMatchOverlay } from "@/components/social/SocialQuickMatchOverlay";
import Home from "@/pages/Home";
import NotFound from "@/pages/NotFound";
import { setAdRequestsPaused } from "@/components/ads/AdSlot";
const DashboardPage = lazy(() => import("@/pages/DashboardPage"));
const CardsPage = lazy(() => import("@/pages/CardsPage"));
const CardDetailPage = lazy(() => import("@/pages/CardDetailPage"));
const RulesPage = lazy(() => import("@/pages/RulesPage"));
const RulingDetailPage = lazy(() => import("@/pages/RulingDetailPage"));
const ProfilePage = lazy(() => import("@/pages/ProfilePage"));
const PublicProfilePage = lazy(() => import("@/pages/PublicProfilePage"));
const SharedDeckPage = lazy(() => import("@/pages/SharedDeckPage"));
const PublicBinderPage = lazy(() => import("@/pages/PublicBinderPage"));
const PublicDecksPage = lazy(() => import("@/pages/PublicDecksPage"));
const CollectionsPage = lazy(() => import("@/pages/CollectionsPage"));
const SetDetailPage = lazy(() => import("@/pages/SetDetailPage"));
const SeriesHubPage = lazy(() => import("@/pages/SeriesHubPage"));
const SeriesDetailPage = lazy(() => import("@/pages/SeriesDetailPage"));
const ArticlesPage = lazy(() => import("@/pages/ArticlesPage"));
const ArticleDetailPage = lazy(() => import("@/pages/ArticleDetailPage"));
const BinderPage = lazy(() => import("@/pages/BinderPage"));
const BinderListPage = lazy(() => import("@/pages/BinderListPage"));
const AuthPage = lazy(() => import("@/pages/AuthPage"));
const ChangelogPage = lazy(() => import("@/pages/ChangelogPage"));

const DeckbuilderPage = lazy(() => import("@/pages/DeckbuilderPage"));
const DeckListPage = lazy(() => import("@/pages/DeckListPage"));
const StatsPage = lazy(() => import("@/pages/StatsPage"));
const RegionalMetaPage = lazy(() => import("@/pages/RegionalMetaPage"));
const AdminPage = lazy(() => import("@/pages/AdminPage"));
const AdminDashboardPage = lazy(() => import("@/pages/AdminDashboardPage"));
const OrganizerPage = lazy(() => import("@/pages/OrganizerPage"));
const SimulatorSandboxPage = lazy(() => import("@/pages/SimulatorSandboxPage"));
const RankingPage = lazy(() => import("@/pages/RankingPage"));
const SimulatorMatchPage = lazy(() => import("@/pages/SimulatorMatchPage"));
const SimulatorTrainingPage = lazy(() => import("@/pages/SimulatorTrainingPage"));
const SimulatorMultiplayerPage = lazy(() => import("@/pages/SimulatorMultiplayerPage"));
// Preview de layout cru do simulador (docs/38, Frente 4) — SEM auth. A rota
// existe sempre (inclusive em produção), mas a página só renderiza pra quem
// tem a permissão de runtime (DEV, `VITE_LAYOUT_PREVIEW=1`, ou já abriu a rota
// com `?preview=1` uma vez) — ver `previewLayoutEnabled` / previewLayoutGate.ts.
// É 100% dados de exemplo: sem auth, sem backend. Serve pra iterar o visual e
// pra simular efeitos nos tutoriais de Regras.
const SimulatorLayoutPreviewPage = lazy(() => import("@/pages/SimulatorLayoutPreviewPage"));
// Dashboards de Fase 4 (docs/44 §6.1 e §6.3) — só ADMIN, rotas de 2 segmentos
// sob /admin (o AdminPage monolítico só casa /admin/:section de 1 segmento).
const SimulatorCoveragePage = lazy(() => import("@/pages/admin/SimulatorCoveragePage"));
const SimulatorAuthoringPage = lazy(() => import("@/pages/admin/SimulatorAuthoringPage"));
// CMS de Artigos (Módulo Editorial) -- "articles" é 1 segmento, então precisa vir ANTES de
// /admin/:section no Switch (senão o AdminPage monolítico "ganha" a rota, ver comentário acima).
const AdminArticlesPage = lazy(() => import("@/pages/admin/AdminArticlesPage"));
const AdminPrivacyPage = lazy(() => import("@/pages/admin/AdminPrivacyPage"));
const AdminInstructorDeskPage = lazy(() => import("@/pages/admin/AdminInstructorDeskPage"));
const PlayerPrivacyRequestPage = lazy(() => import("@/pages/privacy/PlayerPrivacyRequestPage"));
const LgsTvDisplayPage = lazy(() => import("@/pages/tournaments/LgsTvDisplayPage"));
const EventCheckinPage = lazy(() => import("@/pages/tournaments/EventCheckinPage"));
const ZeroTerminalPage = lazy(() => import("@/pages/ZeroTerminalPage"));

// Páginas públicas do Veda System (resultados de torneios, reports, decklists, jogadores e arquétipos)
const VedaTournamentsPage = lazy(() => import("@/pages/veda/VedaTournamentsPage"));
const VedaTournamentReportPage = lazy(() => import("@/pages/veda/VedaTournamentReportPage"));
const VedaDecklistPage = lazy(() => import("@/pages/veda/VedaDecklistPage"));
const VedaPlayerPage = lazy(() => import("@/pages/veda/VedaPlayerPage"));
const VedaArchetypesPage = lazy(() => import("@/pages/veda/VedaArchetypesPage"));
const VedaArchetypeDetailPage = lazy(() => import("@/pages/veda/VedaArchetypeDetailPage"));
const ForgotPasswordPage = lazy(() => import("@/pages/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("@/pages/ResetPasswordPage"));
const VerifyEmailPage = lazy(() => import("@/pages/VerifyEmailPage"));
const PrivacyPage = lazy(() => import("@/pages/LegalPages").then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import("@/pages/LegalPages").then((m) => ({ default: m.TermsPage })));
const AboutPage = lazy(() => import("@/pages/AboutPage"));
const SupportPage = lazy(() => import("@/pages/SupportPage"));
const SupportersPage = lazy(() => import("@/pages/SupportersPage"));

function RouteLoader({ label }: { label: string }) {
  return <GlobalLoader label={tr(`Abrindo ${label}`, "Loading")} />;
}

function LazyRoute({ label, children }: { label: string; children: ReactNode }) {
  return <Suspense fallback={<RouteLoader label={label} />}>{children}</Suspense>;
}

function RequireAuth({ children, adminOnly = false, hosterOnly = false }: { children: ReactNode; adminOnly?: boolean; hosterOnly?: boolean }) {
  const { isAuthenticated, user } = useAuth();
  const [location, navigate] = useLocation();
  // hosterOnly libera pra quem tem a flag isHoster (concedida pelo admin) OU é ADMIN
  // direto -- não é um degrau de role, é uma capacidade extra por fora.
  const deniedByHoster = hosterOnly && !(user?.isHoster || user?.role === "ADMIN");

  useEffect(() => {
    if (!isAuthenticated) {
      const redirectParam = location && location !== "/login" ? `?redirect=${encodeURIComponent(location)}` : "";
      navigate(`/login${redirectParam}`, { replace: true });
      return;
    }
    if (adminOnly && user?.role !== "ADMIN") {
      toast.error(tr("Acesso negado: área restrita a administradores.", "Access denied: admins only."));
      navigate("/portal", { replace: true });
      return;
    }
    if (deniedByHoster) {
      toast.error(tr("Acesso negado: área restrita a organizadores.", "Access denied: organizers only."));
      navigate("/portal", { replace: true });
    }
  }, [adminOnly, deniedByHoster, isAuthenticated, navigate, user?.role, location]);

  if (!isAuthenticated || (adminOnly && user?.role !== "ADMIN") || deniedByHoster) {
    return <GlobalLoader label={tr("Validando credenciais", "Checking your session")} />;
  }

  return <>{children}</>;
}

/** Metadados de SEO padrão da rota (title, description, canonical, robots) a cada troca de caminho.
 *  Páginas de detalhe refinam com `usePageMeta` quando os dados chegam. */
function RouteMeta() {
  const [location] = useLocation();
  useEffect(() => {
    const meta = routeMetaFor(location);
    applyPageMeta(meta);
    // login, painel, ferramentas logadas: sem anúncio (a 404 pausa por conta própria em NotFound)
    setAdRequestsPaused(Boolean(meta.noindex) || serverMarkedNoindex(location));
  }, [location]);
  return null;
}

function AppRouter() {
  return (
    <Router>
      <RouteMeta />
      <SocialQuickMatchOverlay>
        <Suspense fallback={<GlobalLoader label={tr("Carregando portal", "Loading")} />}>
          <Switch>
        <Route path="/login" component={AuthPage} />
        <Route path="/auth">{() => <Redirect to="/login" replace />}</Route>
        <Route path="/recuperar-senha">{() => <LazyRoute label="Recuperar senha"><ForgotPasswordPage /></LazyRoute>}</Route>
        <Route path="/redefinir-senha">{() => <LazyRoute label="Redefinir senha"><ResetPasswordPage /></LazyRoute>}</Route>
        <Route path="/confirmar-email">{() => <LazyRoute label="Confirmar e-mail"><VerifyEmailPage /></LazyRoute>}</Route>
        <Route path="/privacidade/ocultar-perfil">{() => <LazyRoute label="Ocultar meu nome"><PlayerPrivacyRequestPage /></LazyRoute>}</Route>
        <Route path="/privacidade">{() => <LazyRoute label="Política de Privacidade"><PrivacyPage /></LazyRoute>}</Route>
        <Route path="/termos">{() => <LazyRoute label="Termos de Uso"><TermsPage /></LazyRoute>}</Route>
        <Route path="/sobre">{() => <LazyRoute label="Sobre"><AboutPage /></LazyRoute>}</Route>
        <Route path="/apoie">{() => <LazyRoute label="Apoie"><SupportPage /></LazyRoute>}</Route>
        <Route path="/apoiadores">{() => <LazyRoute label="Apoiadores"><SupportersPage /></LazyRoute>}</Route>
        <Route path="/portal">{() => <RequireAuth><DashboardPage /></RequireAuth>}</Route>
        <Route path="/binders">{() => <RequireAuth><BinderListPage /></RequireAuth>}</Route>
        <Route path="/binders/:id">{() => <RequireAuth><BinderPage /></RequireAuth>}</Route>
        <Route path="/decks" component={PublicDecksPage} />
        <Route path="/deck/:shareId" component={SharedDeckPage} />
        <Route path="/binder/:shareId" component={PublicBinderPage} />
        <Route path="/sets/:code" component={SetDetailPage} />
        <Route path="/sets" component={CollectionsPage} />
        <Route path="/series/:slug" component={SeriesDetailPage} />
        <Route path="/series" component={SeriesHubPage} />
        <Route path="/articles/:slug" component={ArticleDetailPage} />
        <Route path="/articles" component={ArticlesPage} />
        <Route path="/database" component={CardsPage} />
        <Route path="/eventos">{() => <Redirect to="/torneios" />}</Route>
        <Route path="/novidades" component={ChangelogPage} />
        <Route path="/stats">{() => <LazyRoute label="Analytics"><StatsPage /></LazyRoute>}</Route>
        <Route path="/metagame/regional">{() => <LazyRoute label="Metagame Regional"><RegionalMetaPage /></LazyRoute>}</Route>
        {/* Veda System — resultados de torneio, reports, decklists, jogadores e arquétipos */}
        <Route path="/torneios/:id/lista/:entryId">
          {() => (
            <LazyRoute label="Decklist">
              <VedaDecklistPage />
            </LazyRoute>
          )}
        </Route>
        <Route path="/torneios/:id">
          {() => (
            <LazyRoute label="Relatório do Torneio">
              <VedaTournamentReportPage />
            </LazyRoute>
          )}
        </Route>
        <Route path="/torneios">
          {() => (
            <LazyRoute label="Torneios">
              <VedaTournamentsPage />
            </LazyRoute>
          )}
        </Route>
        <Route path="/jogadores/:slug">
          {() => (
            <LazyRoute label="Jogador">
              <VedaPlayerPage />
            </LazyRoute>
          )}
        </Route>
        <Route path="/arquetipos/:slug">
          {() => (
            <LazyRoute label="Arquétipo">
              <VedaArchetypeDetailPage />
            </LazyRoute>
          )}
        </Route>
        <Route path="/arquetipos">
          {() => (
            <LazyRoute label="Arquétipos">
              <VedaArchetypesPage />
            </LazyRoute>
          )}
        </Route>
        <Route path="/tournaments">{() => <Redirect to="/torneios" />}</Route>
        <Route path="/cards/:id" component={CardDetailPage} />
        <Route path="/cards" component={CardsPage} />
        <Route path="/rules/:id" component={RulingDetailPage} />
        <Route path="/rules" component={RulesPage} />
        <Route path="/my-decks">{() => <RequireAuth><LazyRoute label="Meus Decks"><DeckListPage /></LazyRoute></RequireAuth>}</Route>
        {/* deckbuilder dentro do painel do usuário (mesma página, layout do painel) */}
        <Route path="/portal/deckbuilder/novo">{() => <RequireAuth><LazyRoute label="Deckbuilder"><DeckbuilderPage inPortal /></LazyRoute></RequireAuth>}</Route>
        <Route path="/portal/deckbuilder/new">{() => <RequireAuth><LazyRoute label="Deckbuilder"><DeckbuilderPage inPortal /></LazyRoute></RequireAuth>}</Route>
        <Route path="/portal/deckbuilder/:id">{() => <RequireAuth><LazyRoute label="Deckbuilder"><DeckbuilderPage inPortal /></LazyRoute></RequireAuth>}</Route>
        <Route path="/portal/deckbuilder">{() => <RequireAuth><LazyRoute label="Deckbuilder"><DeckbuilderPage inPortal /></LazyRoute></RequireAuth>}</Route>
        <Route path="/deckbuilder/novo">{() => <LazyRoute label="Deckbuilder"><DeckbuilderPage /></LazyRoute>}</Route>
        <Route path="/deckbuilder/new">{() => <LazyRoute label="Deckbuilder"><DeckbuilderPage /></LazyRoute>}</Route>
        <Route path="/deckbuilder/:id">{() => <LazyRoute label="Deckbuilder"><DeckbuilderPage /></LazyRoute>}</Route>
        <Route path="/deckbuilder">{() => <LazyRoute label="Deckbuilder"><DeckbuilderPage /></LazyRoute>}</Route>
        <Route path="/profile">{() => <RequireAuth><ProfilePage /></RequireAuth>}</Route>
        <Route path="/organizador">{() => <RequireAuth hosterOnly><LazyRoute label="Organizador"><OrganizerPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/organizador/eventos/:id/tv">
          {(params) => (
            <LazyRoute label="LGS TV Display">
              <LgsTvDisplayPage eventId={params.id} />
            </LazyRoute>
          )}
        </Route>
        <Route path="/eventos/:id/tv">
          {(params) => (
            <LazyRoute label="LGS TV Display">
              <LgsTvDisplayPage eventId={params.id} />
            </LazyRoute>
          )}
        </Route>
        <Route path="/eventos/:id/checkin">
          {(params) => (
            <LazyRoute label="Check-in de Jogador">
              <EventCheckinPage eventId={params.id} />
            </LazyRoute>
          )}
        </Route>
        {/* Hub Zero Terminal (Zero System Central AI) */}
        <Route path="/zero">{() => <LazyRoute label="Zero System"><ZeroTerminalPage /></LazyRoute>}</Route>
        {/* Simulador Beta -- aberto a qualquer usuário logado (decisão do Willen, 2026-08-30); as rotas de servidor
            de depuração/admin continuam hosterRequired, mas o fluxo normal (fila) não precisa mais disso. */}
        <Route path="/simulador">{() => <RequireAuth><LazyRoute label="Simulador"><SimulatorSandboxPage /></LazyRoute></RequireAuth>}</Route>
        {/* Modo treino solo contra o bot heurístico (docs/44 Fase 2 §4.2). */}
        <Route path="/ranking">{() => <LazyRoute label="Ranking"><RankingPage /></LazyRoute>}</Route>
        <Route path="/simulador/treino">{() => <RequireAuth><LazyRoute label="Treino"><SimulatorTrainingPage /></LazyRoute></RequireAuth>}</Route>
        {/* Arena Multiplayer 4P real (Fase 3 / Terminal 2) — 2v2 Tag Team e Battle Royale via Socket.io (ver `server/simulatorSocket4p.ts`). */}
        <Route path="/simulador/multiplayer">{() => <RequireAuth><LazyRoute label="Arena Multiplayer"><SimulatorMultiplayerPage /></LazyRoute></RequireAuth>}</Route>
        {/* Tela de partida dedicada (rodada visual, 2026-08-31) -- só o matchId; o assento é resolvido
            no servidor a partir do usuário logado (ver SimulatorMatchPage.tsx). */}
        <Route path="/simulador/partida/:matchId">
          {(params) => (
            <RequireAuth>
              <LazyRoute label="Partida">
                <SimulatorMatchPage matchId={params.matchId} />
              </LazyRoute>
            </RequireAuth>
          )}
        </Route>
        {/* SEM auth — preview de layout cru (docs/38). Rota sempre montada; a
            página gera 404 interno se o navegador não tem a permissão de runtime. */}
        <Route path="/simulador/preview-layout">
          {() => (
            <LazyRoute label="Preview de Layout">
              <SimulatorLayoutPreviewPage />
            </LazyRoute>
          )}
        </Route>
        <Route path="/u/:username" component={PublicProfilePage} />
        <Route path="/admin/simulador/cobertura">{() => <RequireAuth adminOnly><LazyRoute label="Cobertura de efeitos"><SimulatorCoveragePage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/admin/simulador/autoria">{() => <RequireAuth adminOnly><LazyRoute label="RAG de autoria"><SimulatorAuthoringPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/admin/mesa">{() => <RequireAuth adminOnly><LazyRoute label="Mesa do instrutor"><AdminInstructorDeskPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/admin/privacidade">{() => <RequireAuth adminOnly><LazyRoute label="Privacidade (LGPD)"><AdminPrivacyPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/admin/articles">{() => <RequireAuth adminOnly><LazyRoute label="Artigos"><AdminArticlesPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/admin/dashboard">{() => <RequireAuth adminOnly><LazyRoute label="Dashboard Geral"><AdminDashboardPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/admin">{() => <RequireAuth adminOnly><LazyRoute label="Dashboard Geral"><AdminDashboardPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/admin/:section">{() => <RequireAuth adminOnly><LazyRoute label="Gestão"><AdminPage /></LazyRoute></RequireAuth>}</Route>
        <Route path="/">{() => <Home />}</Route>
        {/* Só as seções da landing; qualquer outro caminho é 404 de verdade (não a landing = soft 404). */}
        <Route path="/:section">{(params) => (HOME_SECTIONS.has(params.section) ? <Home targetSection={params.section} /> : <NotFound />)}</Route>
        <Route component={NotFound} />
      </Switch>
      </Suspense>
      </SocialQuickMatchOverlay>
    </Router>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark" switchable>
        <FactionProvider defaultFaction="hangar">
          <AuthProvider>
            <SiteLanguageProvider>
              <TooltipProvider>
                <Toaster />
                <AppRouter />
                <LanguageSuggestion />
                <ConsentBanner />
              </TooltipProvider>
            </SiteLanguageProvider>
          </AuthProvider>
        </FactionProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
