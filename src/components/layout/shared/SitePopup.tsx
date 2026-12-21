/* Popup de visão única (configurado em Admin → Painel → Popup; server/services/siteConfigService.ts).
 * Cada navegador vê uma vez por `id`: ao abrir, o id vai para o localStorage e não aparece de novo, feche como fechar.
 * Trocar o `id` no admin mostra a nova campanha para todo mundo. Não abre dentro da partida, no admin nem no login,
 * para não atrapalhar quem está jogando ou entrando. */
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api, type SitePopupConfig } from "@/lib/api";
import { useSiteLanguage } from "@/i18n/siteLanguage";

export const POPUP_SEEN_KEY = "anaheimhub:popups-vistos";
/** espera a página assentar antes de abrir */
export const POPUP_DELAY_MS = 1200;
const BLOCKED_PATHS = [/^\/simulador\/partida\//, /^\/admin/, /^\/login/, /^\/cadastro/, /^\/organizador/];

function seenIds(): string[] {
  try {
    const raw = window.localStorage.getItem(POPUP_SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function markSeen(id: string) {
  try {
    const ids = seenIds().filter((v) => v !== id);
    // guarda só os últimos 20: popup antigo não volta porque o id não se repete
    window.localStorage.setItem(POPUP_SEEN_KEY, JSON.stringify([...ids, id].slice(-20)));
  } catch {
    /* navegador sem localStorage (modo privado antigo): mostra, mas não tem como lembrar */
  }
}

export function shouldShowPopup(popup: SitePopupConfig | null | undefined, path: string, seen: string[]): popup is SitePopupConfig {
  if (!popup?.active || !popup.id?.trim() || !popup.title?.trim() || !popup.message?.trim()) return false;
  if (BLOCKED_PATHS.some((re) => re.test(path))) return false;
  return !seen.includes(popup.id);
}

export function SitePopup() {
  const [location] = useLocation();
  const { tr } = useSiteLanguage();
  const [popup, setPopup] = useState<SitePopupConfig | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    api
      .getPublicSiteConfig()
      .then((cfg) => {
        if (!alive || !shouldShowPopup(cfg?.popup, window.location.pathname, seenIds())) return;
        const next = cfg.popup!;
        timer = window.setTimeout(() => {
          if (!alive || !shouldShowPopup(next, window.location.pathname, seenIds())) return;
          markSeen(next.id);
          setPopup(next);
          setOpen(true);
        }, POPUP_DELAY_MS);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
    // uma tentativa por carregamento do shell; trocar de página dentro do site não reabre
  }, []);

  // se a pessoa entrar numa partida com o popup aberto, ele fecha
  useEffect(() => {
    if (open && BLOCKED_PATHS.some((re) => re.test(location))) setOpen(false);
  }, [location, open]);

  if (!popup) return null;
  const paragraphs = popup.message.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="panel-cut max-w-lg rounded-none border-amber-400/40 bg-slate-950 text-white" data-testid="site-popup">
        {popup.badge ? (
          <span className="inline-flex w-fit items-center gap-1.5 border border-amber-400/50 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-300">
            <Sparkles className="size-3" aria-hidden /> {popup.badge}
          </span>
        ) : null}
        <DialogTitle className="font-heading text-2xl uppercase tracking-wide">{popup.title}</DialogTitle>
        <DialogDescription asChild>
          <div className="space-y-3 text-sm leading-6 text-slate-300">
            {paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </DialogDescription>
        <div className="mt-2 flex flex-wrap gap-2">
          {popup.link ? (
            <Button asChild className="rounded-none bg-amber-400 text-slate-950 hover:bg-amber-300" onClick={() => setOpen(false)}>
              <Link href={popup.link}>{popup.linkText || tr("Ver agora", "See now")}</Link>
            </Button>
          ) : null}
          {popup.secondaryLink ? (
            <Button asChild variant="outline" className="rounded-none border-white/20" onClick={() => setOpen(false)}>
              <Link href={popup.secondaryLink}>{popup.secondaryLinkText || tr("Saiba mais", "Learn more")}</Link>
            </Button>
          ) : null}
          <Button variant="ghost" className="rounded-none text-slate-400" onClick={() => setOpen(false)}>
            {tr("Agora não", "Not now")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default SitePopup;
