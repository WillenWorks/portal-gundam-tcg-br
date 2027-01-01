/** Player sem cookies até o visitante dar play. A origem precisa estar no `frame-src` do nginx (deploy/nginx). */
export const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";

/** Link do YouTube → endereço do player; `null` quando não dá para extrair o vídeo (a página mostra só o link). */
export function toYoutubeEmbed(url: string): string | null {
  const match = url.match(/(?:youtu\.be\/|v=)([\w-]{11})/);
  return match ? `${YOUTUBE_EMBED_ORIGIN}/embed/${match[1]}` : null;
}
