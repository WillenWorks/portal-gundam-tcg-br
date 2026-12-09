/* Regras de indexação que o HTML do servidor (server/routes/htmlPages.ts), o sitemap (server/sitemap.ts) e as
 * páginas no navegador precisam aplicar igual: se um diz "indexa" e o outro "noindex", o Google pega o pior. */

/** Erro de API que confirma que o item não existe (ou não é público). Só ele justifica `noindex` no navegador:
 *  falha de rede, 429, 5xx ou bloqueio do robô não dizem nada sobre o item, e o Google renderiza o JavaScript —
 *  um `noindex` aplicado por erro passageiro tira a página do índice. */
export function isNotFoundError(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 404 || status === 410;
}

/** Artigo: só o publicado entra no Google; rascunho / em revisão (prévia de editor) fica fora. Texto gerado por modelo
 *  sem comentário humano (spoiler diário) também fica fora até ganhar a nota do instrutor: conteúdo gerado em escala
 *  é motivo de recusa no AdSense e o Google não indexa. */
export const articleIsIndexable = (post: { status?: string | null; aiDraft?: boolean | null; instructorNote?: string | null }) =>
  post.status === "PUBLISHED" && (!post.aiDraft || Boolean(post.instructorNote?.trim()));

/** Mínimo de torneios para o perfil de jogador entrar no Google. */
export const PLAYER_MIN_TOURNAMENTS = 3;

/** Perfil de jogador (/jogadores/:slug): entra no Google com histórico próprio, de pelo menos 3 torneios. Com 1 ou 2,
 *  a página só repete a linha da classificação que a página do torneio já mostra (o Search Console marcou ~3.500
 *  perfis assim como "rastreada, mas não indexada"). Fica no ar pelo link, com `noindex, follow`. */
export const playerIsIndexable = (player: { results: ReadonlyArray<{ tournamentId: string }> }) =>
  new Set(player.results.map((r) => r.tournamentId)).size >= PLAYER_MIN_TOURNAMENTS;

/** Lista de deck de torneio (/torneios/:id/lista/:entryId): só a do top 8 entra no Google. As outras abrem pelo link
 *  (`noindex, follow`): são muitas, quase iguais às do mesmo arquétipo, e o Google deixava de fora. */
export const DECKLIST_INDEX_MAX_PLACEMENT = 8;
export const decklistIsIndexable = (entry: { placement: number | null | undefined; cardCount: number }) =>
  entry.cardCount > 0 && entry.placement != null && entry.placement >= 1 && entry.placement <= DECKLIST_INDEX_MAX_PLACEMENT;

/** Torneio com menos resultados que isso fica fora do sitemap (a página segue indexável pelo link): tabela curta é
 *  página rala, e o sitemap passa a apontar ao Google só os torneios com conteúdo de verdade. */
export const TOURNAMENT_SITEMAP_MIN_ENTRIES = 8;
