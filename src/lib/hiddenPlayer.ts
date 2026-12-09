/* Jogador que pediu para sair dos resultados de torneio (LGPD). O nome dele vira este rótulo nos resultados, e o
 * rótulo não tem perfil: /jogadores/jogador-oculto é 404, não tem link e não vai para o sitemap. */
export const HIDDEN_PLAYER_NAME = "Jogador oculto";
export const HIDDEN_PLAYER_SLUG = "jogador-oculto";

export const isHiddenPlayerSlug = (slug: string | null | undefined) => slug === HIDDEN_PLAYER_SLUG;
