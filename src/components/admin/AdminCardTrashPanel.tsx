/* Lixeira de cartas do admin (server/routes/cardTrashRoutes.ts): cartas e impressões ocultadas, com "Restaurar".
 * Fica fechada por padrão dentro da aba Cartas e só busca ao abrir. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArchiveRestore, ChevronDown, ChevronUp, Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { api, type AdminCardTrash } from "@/lib/api";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

function Thumb({ src, alt }: { src: string | null; alt: string }) {
  return (
    <div className="h-14 w-10 shrink-0 overflow-hidden border border-white/10 bg-slate-950/60">
      {src ? <img loading="lazy" decoding="async" src={src} alt={alt} className="h-full w-full object-cover" /> : null}
    </div>
  );
}

export function AdminCardTrashPanel({ onRestored }: { onRestored?: () => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [data, setData] = useState<AdminCardTrash | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (query: string) => {
    setLoading(true);
    try {
      setData(await api.listCardTrash(query));
    } catch (error: any) {
      toast.error(error?.message || "Erro ao carregar a lixeira.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => void load(q), 250);
    return () => window.clearTimeout(timer);
  }, [open, q, load]);

  const restore = async (kind: "model" | "print", id: string, label: string) => {
    setBusyId(id);
    try {
      const result = kind === "model" ? await api.restoreCard(id) : await api.restoreCardPrint(id);
      toast.success(kind === "model" ? `${label} restaurada (${result.restored} impressão(ões) de volta).` : `Impressão de ${label} restaurada.`);
      await load(q);
      onRestored?.();
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível restaurar.");
    } finally {
      setBusyId(null);
    }
  };

  const total = (data?.models.length ?? 0) + (data?.prints.length ?? 0);

  return (
    <section className="border border-white/10 bg-slate-950/30" aria-label="Lixeira de cartas">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.18em] text-slate-300 hover:bg-white/5"
      >
        <span className="flex items-center gap-2">
          <ArchiveRestore className="size-4 text-primary" /> Lixeira — cartas e impressões ocultadas
          {open && data ? <Badge className="rounded-none border border-white/15 bg-white/5 text-slate-300">{total}</Badge> : null}
        </span>
        {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
      </button>

      {open ? (
        <div className="space-y-4 border-t border-white/10 p-4">
          <label className="relative block max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código ou nome" aria-label="Buscar na lixeira" className="rounded-none pl-9" />
          </label>

          {loading && !data ? (
            <p className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="size-4 animate-spin" /> Carregando…</p>
          ) : total === 0 ? (
            <p className="text-xs text-slate-500">Nada oculto{q.trim() ? " com essa busca" : ""}.</p>
          ) : (
            <div className="space-y-5">
              {data?.models.length ? (
                <div className="space-y-2">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Cartas inteiras</h3>
                  {data.models.map((m) => (
                    <div key={m.id} className="flex items-center gap-3 border border-white/10 p-2">
                      <Thumb src={m.imageUrl} alt={m.namePt || m.nameEn} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs uppercase tracking-[0.16em] text-slate-500">{m.code} · {m.setCode || "—"} · {m.printCount} impressão(ões)</p>
                        <p className="truncate font-medium">{m.namePt || m.nameEn}</p>
                        <p className="text-xs text-slate-500">Ocultada em {when(m.deletedAt)}</p>
                      </div>
                      <Button variant="outline" className="rounded-none" disabled={busyId === m.id} onClick={() => restore("model", m.id, m.code)}>
                        {busyId === m.id ? <Loader2 className="size-4 animate-spin" /> : "Restaurar"}
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}

              {data?.prints.length ? (
                <div className="space-y-2">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Impressões (a carta continua ativa)</h3>
                  {data.prints.map((p) => (
                    <div key={p.id} className="flex items-center gap-3 border border-white/10 p-2">
                      <Thumb src={p.imageUrl} alt={p.nameEn} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs uppercase tracking-[0.16em] text-slate-500">{p.code} · {p.setCode || "—"} · {p.rarity || "—"}</p>
                        <p className="truncate font-medium">{p.nameEn}</p>
                        <p className="text-xs text-slate-500">Ocultada em {when(p.deletedAt)}</p>
                      </div>
                      <Button variant="outline" className="rounded-none" disabled={busyId === p.id} onClick={() => restore("print", p.id, p.code)}>
                        {busyId === p.id ? <Loader2 className="size-4 animate-spin" /> : "Restaurar"}
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
              {(data?.models.length ?? 0) >= 100 || (data?.prints.length ?? 0) >= 100 ? (
                <p className="text-xs text-slate-500">Mostrando as 100 mais recentes de cada tipo — use a busca para achar outras.</p>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

export default AdminCardTrashPanel;
