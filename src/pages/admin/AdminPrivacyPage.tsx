import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { AdminShell } from "@/components/layout/AdminShell";
import { Button } from "@/components/ui/button";
import { api, type PlayerPrivacyRequest } from "@/lib/api";
import { refreshAdminInbox } from "@/hooks/useAdminInbox";

const STATUS_LABEL: Record<PlayerPrivacyRequest["status"], string> = { pending: "Na fila", done: "Ocultado", rejected: "Recusado" };
type Filter = "pending" | "all";

const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Fila LGPD: pedidos para ocultar o nome do jogador nos resultados de torneio. */
export default function AdminPrivacyPage() {
  const [filter, setFilter] = useState<Filter>("pending");
  const [requests, setRequests] = useState<PlayerPrivacyRequest[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    setRequests(null);
    api.listPlayerPrivacyRequests(filter).then((r) => setRequests(r.requests)).catch(() => setRequests([]));
  }, [filter]);
  useEffect(load, [load]);

  async function act(request: PlayerPrivacyRequest, action: "approve" | "reject") {
    if (action === "approve" && !window.confirm(`Ocultar "${request.playerName}" em todos os resultados? Não dá para desfazer pelo site.`)) return;
    setBusy(request.id);
    try {
      if (action === "approve") {
        const result = await api.approvePlayerPrivacyRequest(request.id);
        toast.success(`Nome ocultado em ${result.tournaments} torneio(s).`);
      } else {
        await api.rejectPlayerPrivacyRequest(request.id);
        toast.success("Pedido recusado.");
      }
      refreshAdminInbox();
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falhou.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <AdminShell breadcrumbs={[{ label: "Privacidade (LGPD)" }]}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl uppercase text-white">Pedidos para ocultar jogador</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
              Confira se o pedido faz sentido (o perfil existe, a mensagem não é trote) e aprove. Aprovar troca o nome por “Jogador oculto”
              em todos os resultados, tira o perfil do ar e as próximas importações mantêm o nome oculto. Se a pessoa deixou contato, avise
              quando terminar.
            </p>
          </div>
          <div className="flex gap-2">
            {(["pending", "all"] as const).map((f) => (
              <Button key={f} size="sm" variant={filter === f ? "default" : "outline"} className="rounded-none text-xs uppercase" onClick={() => setFilter(f)}>
                {f === "pending" ? "Na fila" : "Todos"}
              </Button>
            ))}
          </div>
        </div>

        {requests === null ? <p className="text-sm text-slate-400">Carregando…</p> : null}
        {requests?.length === 0 ? <p className="text-sm text-slate-400">Nenhum pedido {filter === "pending" ? "na fila" : "ainda"}.</p> : null}

        <ul className="space-y-3">
          {requests?.map((r) => (
            <li key={r.id} className="border border-white/10 bg-slate-900/60 p-4 text-sm text-slate-300">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-white">{r.playerName}</span>{" "}
                  {r.status === "done" ? (
                    <span className="font-mono text-xs text-slate-500">/jogadores/{r.playerSlug}</span>
                  ) : (
                    <Link href={`/jogadores/${encodeURIComponent(r.playerSlug)}`} className="font-mono text-xs text-primary underline">
                      /jogadores/{r.playerSlug}
                    </Link>
                  )}
                </div>
                <span className="font-mono text-[11px] uppercase text-slate-400">
                  {STATUS_LABEL[r.status]} · {when(r.createdAt)}
                </span>
              </div>
              {r.contact ? <p className="mt-2 text-xs"><span className="text-slate-500">Contato:</span> {r.contact}</p> : null}
              {r.message ? <p className="mt-2 whitespace-pre-wrap text-xs text-slate-300">{r.message}</p> : null}
              {r.status === "pending" ? (
                <div className="mt-3 flex gap-2">
                  <Button size="sm" className="rounded-none text-xs uppercase" disabled={busy === r.id} onClick={() => act(r, "approve")}>
                    Ocultar nome
                  </Button>
                  <Button size="sm" variant="outline" className="rounded-none text-xs uppercase" disabled={busy === r.id} onClick={() => act(r, "reject")}>
                    Recusar
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </AdminShell>
  );
}
