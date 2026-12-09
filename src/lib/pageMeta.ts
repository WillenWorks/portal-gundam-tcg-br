/* Metadados de SEO por página (title, description, canonical, Open Graph, robots).
 *
 * O app é uma SPA: o index.html só tem os metadados da home. Aqui cada rota ganha os seus —
 * `RouteMeta` (em App.tsx) aplica os padrões da rota a cada troca de caminho, e as páginas de
 * detalhe (carta, deck, artigo, coleção, série) chamam `usePageMeta` quando os dados chegam
 * para pôr o nome do item. O Google renderiza JS e lê esses valores. */
import { useEffect } from "react";
import { DEFAULT_DESCRIPTION, DEFAULT_IMAGE, SITE_URL, formatTitle, routeMetaFor, type PageMeta } from "./pageMetaRoutes";

export { DEFAULT_DESCRIPTION, HOME_SECTIONS, SITE_NAME, SITE_URL, formatTitle, isPrivatePath, routeMetaFor, type PageMeta } from "./pageMetaRoutes";


const normalizePath = (pathname: string) => pathname.replace(/\/+$/, "") || "/";

/* O servidor decide `noindex` com os dados do item (torneio sem resultado, lista fora do top 8, perfil com poucos
 * torneios…). Sem guardar isso, o padrão da rota aplicado ao montar o React trocava a marcação para "index" e o
 * Google, que renderiza o JavaScript, lia a versão errada. Lido uma vez, no carregamento do módulo, antes de
 * qualquer `applyPageMeta`; vale só para o endereço em que a página abriu. */
const serverRobots = typeof document === "undefined" || typeof window === "undefined"
  ? null
  : {
      path: normalizePath(window.location.pathname),
      noindex: /noindex/i.test(document.head.querySelector('meta[name="robots"]')?.getAttribute("content") ?? ""),
    };

/** true quando o HTML do servidor marcou este endereço como `noindex`. */
export function serverMarkedNoindex(pathname: string): boolean {
  return Boolean(serverRobots?.noindex && serverRobots.path === normalizePath(pathname));
}

function setMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function absoluteUrl(src: string) {
  if (/^https?:\/\//i.test(src)) return src;
  return `${SITE_URL}${src.startsWith("/") ? "" : "/"}${src}`;
}

export function applyPageMeta(meta: PageMeta) {
  if (typeof document === "undefined") return;
  const path = meta.path ?? (window.location.pathname.replace(/\/+$/, "") || "/");
  const title = formatTitle(meta.title);
  const description = (meta.description || DEFAULT_DESCRIPTION).replace(/\s+/g, " ").trim().slice(0, 300);
  const url = `${SITE_URL}${path === "/" ? "/" : path}`;
  document.title = title;
  setMeta("name", "description", description);
  const noindex = Boolean(meta.noindex) || serverMarkedNoindex(window.location.pathname);
  setMeta("name", "robots", noindex ? "noindex, follow" : "index, follow");
  setMeta("property", "og:title", title);
  setMeta("property", "og:description", description);
  setMeta("property", "og:url", url);
  setMeta("property", "og:image", absoluteUrl(meta.image || DEFAULT_IMAGE));
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }
  canonical.href = url;
}

/** Metadados específicos de uma página (rode quando os dados do item chegarem).
 *  Sem `meta` (ainda carregando) não faz nada e ficam os padrões da rota. */
export function usePageMeta(meta: PageMeta | null | undefined) {
  const key = meta ? JSON.stringify(meta) : "";
  useEffect(() => {
    if (!meta) return;
    const base = routeMetaFor(window.location.pathname);
    applyPageMeta({ ...base, ...meta, noindex: meta.noindex ?? base.noindex });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
