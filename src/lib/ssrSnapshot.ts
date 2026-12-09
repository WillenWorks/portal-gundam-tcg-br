/* Conteúdo que o servidor escreveu no HTML da página (server/htmlMeta.ts → `<main data-ssr>`), guardado antes do
 * React montar e apagar o #root. Serve de reserva quando a API falha por motivo passageiro (429, 5xx, rede):
 * em vez de trocar a página por uma tela de erro (que o Google lê como "soft 404"), a página continua mostrando
 * o mesmo conteúdo que o robô já recebeu do servidor. Vale só para o endereço em que a página foi aberta. */

let snapshot: { path: string; html: string } | null = null;

/** Chamar uma vez, antes do `createRoot` (src/main.tsx). */
export function captureSsrSnapshot(doc: Document = document, pathname: string = window.location.pathname): void {
  const main = doc.querySelector<HTMLElement>("#root main[data-ssr]");
  const html = main?.innerHTML.trim();
  snapshot = html ? { path: pathname, html } : null;
}

/** O HTML do servidor para o endereço atual, ou null se a página atual não é a que abriu o site. */
export function getSsrSnapshot(pathname: string = typeof window === "undefined" ? "" : window.location.pathname): string | null {
  if (!snapshot || snapshot.path !== pathname) return null;
  return snapshot.html;
}

/** Só para testes. */
export function resetSsrSnapshot(): void {
  snapshot = null;
}
