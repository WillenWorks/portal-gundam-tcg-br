import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/layout/AdminShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, type InstructorDeskPost, type PilotTip } from "@/lib/api";
import { cardPath } from "@/lib/cardPath";
import { refreshAdminInbox } from "@/hooks/useAdminInbox";
import { wordDiff } from "@/lib/wordDiff";

const TYPE_LABEL: Record<string, string> = {
  PILOT_MANUAL: "Manual do Piloto",
  ACADEMY: "Academia",
  SPOILER_ANALYSIS: "Spoiler analisado",
  TOURNAMENT_REPORT: "Últimas Notícias",
  META_INSIGHT: "Boletim do Meta",
  TEST_REPORT: "Relatório de Teste",
  CARD_SPOTLIGHT: "Carta da semana",
  DECK_FEATURE: "Deck em destaque",
  SPOILER_DIGEST: "Spoiler do dia",
  ARTICLE: "Artigo",
};

type Suggestion = { text: string; changes: string[]; model: string; problems: { numbers: string[]; links: string[] } };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "sem horário");

function DiffColumns({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => wordDiff(before, after), [before, after]);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div>
        <p className="mb-1 text-[11px] font-mono uppercase tracking-[0.14em] text-slate-400">Seu texto</p>
        <div className="min-h-24 whitespace-pre-wrap border border-white/10 bg-slate-950/60 p-3 text-sm leading-6 text-slate-200">
          {parts.filter((p) => p.kind !== "added").map((p, i) => (
            <span key={i} className={p.kind === "removed" ? "bg-red-500/25 text-red-200 line-through decoration-red-300/60" : undefined}>{p.text}</span>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1 text-[11px] font-mono uppercase tracking-[0.14em] text-slate-400">Versão da IA (só complementa)</p>
        <div className="min-h-24 whitespace-pre-wrap border border-white/10 bg-slate-950/60 p-3 text-sm leading-6 text-slate-200">
          {parts.filter((p) => p.kind !== "removed").map((p, i) => (
            <span key={i} className={p.kind === "added" ? "bg-emerald-500/25 text-emerald-100" : undefined}>{p.text}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function DeskItem({ post, onDone }: { post: InstructorDeskPost; onDone: () => void }) {
  const [draft, setDraft] = useState(post.instructorDraft ?? "");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [final, setFinal] = useState<string | null>(null);
  const [busy, setBusy] = useState<"ai" | "approve" | "discard" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slides = post.mediaUrls.length ? post.mediaUrls : post.imageUrl ? [post.imageUrl] : [];
  const blocked = suggestion ? suggestion.problems.numbers.length + suggestion.problems.links.length > 0 : false;

  async function complement() {
    setBusy("ai");
    setError(null);
    try {
      const result = await api.complementInstructorText(post.id, draft);
      setSuggestion(result);
      setFinal(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "A IA não respondeu.");
    } finally {
      setBusy(null);
    }
  }

  async function approve(text: string) {
    if (post.needsInstructor && !text.trim()) {
      setError("Post de análise precisa das suas dicas de jogadas.");
      return;
    }
    setBusy("approve");
    setError(null);
    try {
      await api.approveInstructorPost(post.id, { text, draft });
      toast.success(post.scheduledFor && new Date(post.scheduledFor) > new Date() ? `Aprovado: sai ${when(post.scheduledFor)}.` : "Aprovado.");
      refreshAdminInbox();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao aprovar.");
    } finally {
      setBusy(null);
    }
  }

  async function discard() {
    if (!window.confirm(`Descartar "${post.title || "este rascunho"}"?\n\nNada é enviado ao Instagram e ele sai da mesa. Se mudar de ideia, ele fica no filtro "Descartados" da aba Social do painel.`)) return;
    setBusy("discard");
    setError(null);
    try {
      await api.discardInstructorPost(post.id);
      toast.success("Descartado: não vai ser publicado.");
      refreshAdminInbox();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao descartar.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="space-y-4 border border-white/10 bg-slate-900/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="mr-2 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[11px] uppercase text-amber-300">{TYPE_LABEL[post.type] ?? post.type}</span>
          <span className="font-semibold text-white">{post.title || "Sem título"}</span>
        </div>
        <span className="font-mono text-[11px] uppercase text-slate-400">{when(post.scheduledFor)}</span>
      </div>

      {slides.length ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {slides.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer" className="shrink-0">
              {/\.mp4$/i.test(url) ? (
                <video src={url} className="h-40 w-auto border border-white/10" muted />
              ) : (
                <img src={url} alt="" loading="lazy" className="h-40 w-auto border border-white/10" />
              )}
            </a>
          ))}
        </div>
      ) : null}

      <details className="text-sm text-slate-300">
        <summary className="cursor-pointer text-xs uppercase tracking-[0.14em] text-slate-400">Legenda e dados do post</summary>
        <p className="mt-2 whitespace-pre-wrap">{post.caption}</p>
        {post.facts.length ? <pre className="mt-2 whitespace-pre-wrap text-xs text-slate-400">{post.facts.join("\n")}</pre> : null}
        {post.sources.length ? (
          <ul className="mt-2 text-xs">
            {post.sources.map((s) => (
              <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer" className="text-primary underline">{s.label}</a></li>
            ))}
          </ul>
        ) : null}
      </details>

      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-300">
          Dicas de jogadas {post.needsInstructor ? "(obrigatório neste post)" : "(opcional)"}
        </span>
        <Textarea
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setSuggestion(null);
            setFinal(null);
          }}
          rows={6}
          maxLength={8000}
          placeholder="Como você joga com isso? Quando segura, quando baixa, o que cuidar no matchup… Escreva do seu jeito: a IA só corrige e organiza."
          className="mt-1.5 font-[cursive]"
        />
      </label>

      {suggestion ? (
        <div className="space-y-3">
          <DiffColumns before={draft} after={final ?? suggestion.text} />
          {suggestion.changes.length ? (
            <p className="text-xs text-slate-400">O que a IA mudou: {suggestion.changes.join(" · ")}</p>
          ) : null}
          {blocked ? (
            <p className="border border-red-400/40 bg-red-400/10 p-2 text-xs text-red-200">
              A versão da IA está bloqueada:
              {suggestion.problems.numbers.length ? ` números que não estão nas suas dicas nem nos dados (${suggestion.problems.numbers.join(", ")});` : ""}
              {suggestion.problems.links.length ? ` links fora das fontes (${suggestion.problems.links.join(", ")});` : ""} edite abaixo ou use o seu texto.
            </p>
          ) : null}
          <label className="block">
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-slate-400">Ajustar a versão da IA antes de aprovar</span>
            <Textarea value={final ?? suggestion.text} onChange={(e) => setFinal(e.target.value)} rows={5} maxLength={8000} className="mt-1" />
          </label>
        </div>
      ) : null}

      {error ? <p className="border border-red-400/40 bg-red-400/10 p-2 text-xs text-red-200">{error}</p> : null}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="rounded-none text-xs uppercase" disabled={!draft.trim() || busy !== null} onClick={complement}>
          {busy === "ai" ? "IA revisando…" : "Complementar com IA"}
        </Button>
        {suggestion ? (
          <Button size="sm" className="rounded-none text-xs uppercase" disabled={busy !== null} onClick={() => approve(final ?? suggestion.text)}>
            Aprovar com a versão da IA
          </Button>
        ) : null}
        <Button size="sm" variant={suggestion ? "outline" : "default"} className="rounded-none text-xs uppercase" disabled={busy !== null || (post.needsInstructor && !draft.trim())} onClick={() => approve(draft)}>
          {busy === "approve" ? "Aprovando…" : post.needsInstructor || draft.trim() ? "Aprovar com o meu texto" : "Aprovar sem dicas"}
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto rounded-none text-xs uppercase text-red-300 hover:bg-red-500/10 hover:text-red-200" disabled={busy !== null} onClick={discard}>
          {busy === "discard" ? "Descartando…" : "Descartar (não postar)"}
        </Button>
      </div>
    </li>
  );
}

/** Mesa do instrutor: posts de análise esperam as dicas de jogadas; os de dados podem ganhar uma nota opcional. */
/** Dicas que chegaram pelo Relatório de Piloto: só viram citação em post com a autorização de quem escreveu. */
function CommunityTips() {
  const [tips, setTips] = useState<PilotTip[] | null>(null);
  const load = useCallback(() => {
    api.listPilotTips("pending").then((r) => setTips(r.tips)).catch(() => setTips([]));
  }, []);
  useEffect(load, [load]);

  async function decide(id: string, status: "approved" | "hidden") {
    try {
      await api.setPilotTipStatus(id, status);
      setTips((list) => (list ? list.filter((t) => t.id !== id) : list));
      refreshAdminInbox();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não deu para salvar.");
    }
  }

  if (!tips?.length) return null;
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400">Dicas da comunidade ({tips.length})</h3>
      <p className="max-w-3xl text-xs leading-5 text-slate-400">
        Chegaram pelo Relatório de Piloto. “Usar” deixa a dica disponível como material para os seus textos; só dá para citar no
        post quem marcou a autorização de citação. “Ocultar” tira da fila sem apagar a resposta.
      </p>
      <ul className="space-y-3">
        {tips.map((t) => (
          <li key={t.id} className="border border-white/10 bg-slate-900/50 p-3 text-sm text-slate-200">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase text-slate-500">
              <a className="text-primary hover:underline" href={t.itemType === "card" ? cardPath({ code: t.itemKey }) : `/arquetipos/${t.itemKey}`} target="_blank" rel="noreferrer">
                {t.itemType === "card" ? "Carta" : "Deck"} {t.itemKey}
              </a>
              <span>· {t.mode === "prediction" ? "palpite de spoiler" : "relatório"}</span>
              <span>· {t.weight === 1 ? "conta logada" : "sem conta"}</span>
              <span className={t.quoteConsent ? "text-emerald-400" : ""}>· {t.quoteConsent ? `pode citar${t.quoteName ? ` como ${t.quoteName}` : ""}` : "não citar"}</span>
            </div>
            <p className="mt-2 whitespace-pre-line leading-6">{t.tip}</p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" className="rounded-none text-xs uppercase" onClick={() => decide(t.id, "approved")}>Usar</Button>
              <Button size="sm" variant="ghost" className="rounded-none text-xs uppercase" onClick={() => decide(t.id, "hidden")}>Ocultar</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AdminInstructorDeskPage() {
  const [posts, setPosts] = useState<InstructorDeskPost[] | null>(null);
  const load = useCallback(() => {
    api.getInstructorDesk().then((r) => setPosts(r.posts)).catch(() => setPosts([]));
  }, []);
  useEffect(load, [load]);

  const analysis = posts?.filter((p) => p.needsInstructor && !p.instructorText) ?? [];
  const others = posts?.filter((p) => !(p.needsInstructor && !p.instructorText)) ?? [];

  return (
    <AdminShell breadcrumbs={[{ label: "Mesa do instrutor" }]}>
      <div className="space-y-6">
        <div>
          <h2 className="font-heading text-xl uppercase text-white">Mesa do instrutor</h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-400">
            Posts de análise (Manual do Piloto, Academia, spoiler analisado) só saem com as suas dicas de jogadas, aprovadas aqui.
            A IA só corrige, organiza e liga a fontes do próprio post; número ou link que não estava nas suas dicas nem nos dados
            bloqueia a aprovação. Ao aprovar, o carrossel ganha o slide “Dicas do instrutor” e o site ganha o artigo completo com a
            sua nota em destaque. Posts só de dados saem sozinhos no horário se ninguém descartar. “Descartar” tira o rascunho da fila sem enviar nada.
          </p>
        </div>

        {posts === null ? <p className="text-sm text-slate-400">Carregando…</p> : null}

        <section className="space-y-3">
          <h3 className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400">Esperando as suas dicas ({analysis.length})</h3>
          {posts && !analysis.length ? <p className="text-sm text-slate-400">Nada esperando agora.</p> : null}
          <ul className="space-y-4">{analysis.map((p) => <DeskItem key={p.id} post={p} onDone={load} />)}</ul>
        </section>

        {others.length ? (
          <section className="space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-[0.2em] text-slate-400">Outros rascunhos em aberto ({others.length})</h3>
            <ul className="space-y-4">{others.map((p) => <DeskItem key={p.id} post={p} onDone={load} />)}</ul>
          </section>
        ) : null}

        <CommunityTips />
      </div>
    </AdminShell>
  );
}
