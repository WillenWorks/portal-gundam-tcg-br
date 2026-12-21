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

/** Perfil de jogador (/jogadores/:slug): fica sempre fora do Google (`noindex, follow`) e fora do sitemap.
 *  A página é uma tabela montada com resultados coletados de terceiros (deckbuilder da Egman Events), sem texto próprio: o
 *  AdSense recusou o site por "conteúdo de baixo valor" com ~1.500 perfis assim no sitemap (dez/2026), e as
 *  políticas do Google tratam páginas geradas em escala a partir de dados alheios como conteúdo de pouco valor.
 *  O perfil continua no ar para quem chega pelo link. Mantém a assinatura para o dia em que o perfil ganhar texto
 *  próprio (ex.: bio escrita pelo jogador com conta no site). */
export const playerIsIndexable = (_player: { results: ReadonlyArray<{ tournamentId: string }> }) => false;

/** Torneio (/torneios/:id): só entra no Google quando um artigo indexável do site cita a página — é a análise
 *  própria (relatório, Boletim do Meta) que dá valor a ela. Sem isso, a página é só a classificação coletada da
 *  fonte (mesmo motivo do perfil de jogador). Sem nenhum resultado, nunca. */
export const tournamentIsIndexable = (t: { entryCount: number; citedByArticle: boolean }) => t.entryCount > 0 && t.citedByArticle;

/** Ids de torneio citados num texto (link relativo ou absoluto para /torneios/:id, com ou sem /lista/...). */
export function tournamentIdsCitedIn(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...new Set([...text.matchAll(/\/torneios\/([A-Za-z0-9_-]+)/g)].map((m) => m[1]))];
}

/** Lista de deck de torneio (/torneios/:id/lista/:entryId): só a do top 8, com cartas, de torneio indexável. As
 *  outras abrem pelo link (`noindex, follow`): são muitas, quase iguais às do mesmo arquétipo, e sem a análise do
 *  torneio são só dados coletados da fonte. */
export const DECKLIST_INDEX_MAX_PLACEMENT = 8;
export const decklistIsIndexable = (entry: { placement: number | null | undefined; cardCount: number; tournamentIndexable: boolean }) =>
  entry.tournamentIndexable && entry.cardCount > 0 && entry.placement != null && entry.placement >= 1 && entry.placement <= DECKLIST_INDEX_MAX_PLACEMENT;
