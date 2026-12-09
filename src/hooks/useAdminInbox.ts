import { useEffect, useState } from "react";
import { api, type AdminInbox } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

/** Pedido para os contadores do admin se atualizarem já (depois de aprovar/recusar algo). */
export const ADMIN_INBOX_REFRESH_EVENT = "anaheimhub:admin-inbox-refresh";
export function refreshAdminInbox() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ADMIN_INBOX_REFRESH_EVENT));
}

const POLL_MS = 120_000;

/** Itens esperando o admin (badge do botão "Admin" e do menu do painel). Para quem não é admin, sempre null. */
export function useAdminInbox(): AdminInbox | null {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const [inbox, setInbox] = useState<AdminInbox | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      setInbox(null);
      return;
    }
    let alive = true;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      api.getAdminInbox().then((data) => alive && setInbox(data)).catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(ADMIN_INBOX_REFRESH_EVENT, load);
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(ADMIN_INBOX_REFRESH_EVENT, load);
      window.removeEventListener("focus", load);
    };
  }, [isAdmin]);

  return inbox;
}

export function inboxCountFor(inbox: AdminInbox | null, href: string): number {
  return inbox?.items.filter((i) => i.href === href).reduce((sum, i) => sum + i.count, 0) ?? 0;
}
