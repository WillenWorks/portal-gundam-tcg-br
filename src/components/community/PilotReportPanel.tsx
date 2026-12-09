import { useEffect, useState, type FormEvent } from "react";
import { api, type PilotReportState } from "@/lib/api";
import { executeRecaptcha } from "@/lib/recaptcha";
import { useAuth } from "@/contexts/AuthContext";
import { trackEvent } from "@/lib/consent";
import {
  PILOT_CONSENT_TEXT,
  PILOT_MIN_RESPONSES,
  PILOT_QUOTE_CONSENT_TEXT,
  PILOT_TIP_MAX,
  type PilotAggregate,
  type PilotItemType,
} from "@/lib/pilotReportQuestions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";

const pct = (v: number) => `${Math.round(v * 100)}%`;

function CommunitySays({ aggregate }: { aggregate: PilotAggregate }) {
  return (
    <div className="space-y-4">
      {aggregate.questions.map((q) => (
        <div key={q.id}>
          <p className="text-xs font-semibold text-slate-300 light:text-slate-700">{q.label}</p>
          {q.kind === "scale" ? (
            <p className="mt-1 text-sm">
              <b className="text-amber-300 light:text-amber-700">{String(q.average).replace(".", ",")}</b> de 5{" "}
              <span className="text-xs text-slate-500">({q.minLabel} → {q.maxLabel})</span>
            </p>
          ) : (
            <ul className="mt-1.5 max-w-md space-y-2">
              {q.options.filter((o) => o.share > 0).slice(0, 4).map((o) => (
                <li key={o.value} className="text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span>{o.label}</span>
                    <b className="font-mono text-xs">{pct(o.share)}</b>
                  </div>
                  {/* trilho de largura fixa: as barras se comparam entre si */}
                  <div className="mt-1 h-1.5 bg-white/10 light:bg-slate-200">
                    <div className="h-full bg-primary/80" style={{ width: pct(o.share) }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

/** Relatório de Piloto: formulário da comunidade na página da carta ou do deck. Sem recompensa; uso com autorização. */
export function PilotReportPanel({ itemType, itemKey, itemName }: { itemType: PilotItemType; itemKey: string; itemName: string }) {
  const { isAuthenticated } = useAuth();
  const [state, setState] = useState<PilotReportState | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [tip, setTip] = useState("");
  const [quoteConsent, setQuoteConsent] = useState(false);
  const [quoteName, setQuoteName] = useState("");
  const [consent, setConsent] = useState(false);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .getPilotReport(itemType, itemKey)
      .then((s) => {
        if (!alive) return;
        setState(s);
        if (s.mine) {
          setAnswers(s.mine.answers);
          setTip(s.mine.tip ?? "");
          setQuoteConsent(s.mine.quoteConsent);
        }
      })
      .catch(() => alive && setState(null));
    return () => {
      alive = false;
    };
  }, [itemType, itemKey]);

  if (!state || !state.questions.length) return null;
  const prediction = state.mode === "prediction";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!consent) {
      setMessage({ ok: false, text: "Marque a autorização para enviar." });
      return;
    }
    setSending(true);
    setMessage(null);
    try {
      const recaptchaToken = await executeRecaptcha("PILOT_REPORT").catch(() => null);
      const result = await api.sendPilotReport(itemType, itemKey, { answers, tip: tip.trim() || undefined, quoteConsent, quoteName: quoteName.trim() || undefined, consent, recaptchaToken });
      setState((s) => (s ? { ...s, count: result.count, aggregate: result.aggregate, mine: { answers, tip: tip || null, quoteConsent } } : s));
      trackEvent("pilot_report_sent", { item_type: itemType, mode: result.mode });
      setMessage({ ok: true, text: prediction ? "Palpite registrado. Valeu!" : "Relatório registrado. Valeu!" });
      setOpen(false);
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Não deu para enviar agora." });
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="border border-white/10 bg-slate-900/40 p-4 text-sm text-slate-300 light:border-slate-300 light:bg-white light:text-slate-700" aria-labelledby="pilot-report-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="pilot-report-title" className="font-heading text-lg uppercase text-white light:text-slate-900">
          {prediction ? "Palpite da comunidade" : "Relatório de Piloto"}
        </h2>
        <span className="font-mono text-[11px] uppercase text-slate-500">
          {state.count} {state.count === 1 ? "resposta" : "respostas"}{prediction ? "" : ` · temporada ${state.season}`}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        {prediction
          ? `Carta nova: como você imagina que ${itemName} vai mexer no meta? Depois do lançamento comparamos os palpites com o que aconteceu.`
          : `Você joga com ${itemName}? Conte como usa. As respostas viram “A comunidade diz” aqui e nos posts.`}
      </p>

      <div className="mt-4">
        <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-amber-400">A comunidade diz</p>
        {state.aggregate ? (
          <div className="mt-2">
            <CommunitySays aggregate={state.aggregate} />
            <p className="mt-2 text-[11px] text-slate-500">n = {state.aggregate.n} (contas logadas pesam 1; respostas sem conta, 0,5)</p>
          </div>
        ) : (
          <p className="mt-1 text-xs text-slate-500">
            Aparece com {PILOT_MIN_RESPONSES} respostas. Faltam {Math.max(0, PILOT_MIN_RESPONSES - state.count)}.
          </p>
        )}
      </div>

      {message ? <p className={`mt-3 text-xs ${message.ok ? "text-emerald-300" : "text-red-300"}`}>{message.text}</p> : null}

      {!open ? (
        <Button type="button" size="sm" variant="outline" className="mt-4 rounded-none text-xs uppercase" onClick={() => setOpen(true)}>
          {state.mine ? "Atualizar a minha resposta" : prediction ? "Dar o meu palpite" : "Responder"}
        </Button>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-4">
          {state.questions.map((q) => (
            <fieldset key={q.id}>
              <legend className="text-xs font-semibold text-slate-200 light:text-slate-800">{q.label}</legend>
              {q.kind === "choice" ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {q.options.map((o) => (
                    <label key={o.value} className={`cursor-pointer border px-2.5 py-1.5 text-xs ${answers[q.id] === o.value ? "border-primary bg-primary/15 text-white light:text-slate-900" : "border-white/15 light:border-slate-300"}`}>
                      <input type="radio" name={q.id} value={o.value} checked={answers[q.id] === o.value} onChange={() => setAnswers((a) => ({ ...a, [q.id]: o.value }))} className="sr-only" />
                      {o.label}
                    </label>
                  ))}
                </div>
              ) : (
                <div className="mt-2 flex items-center gap-2 text-xs">
                  <span className="text-slate-500">{q.minLabel}</span>
                  {[1, 2, 3, 4, 5].map((v) => (
                    <label key={v} className={`cursor-pointer border px-2.5 py-1.5 font-mono ${answers[q.id] === v ? "border-primary bg-primary/15 text-white light:text-slate-900" : "border-white/15 light:border-slate-300"}`}>
                      <input type="radio" name={q.id} value={v} checked={answers[q.id] === v} onChange={() => setAnswers((a) => ({ ...a, [q.id]: v }))} className="sr-only" />
                      {v}
                    </label>
                  ))}
                  <span className="text-slate-500">{q.maxLabel}</span>
                </div>
              )}
            </fieldset>
          ))}

          <label className="block">
            <span className="text-xs font-semibold text-slate-200 light:text-slate-800">
              {prediction ? "Como e quando você usaria? (opcional)" : "Uma dica de como jogar com ela (opcional)"}
            </span>
            <Textarea value={tip} onChange={(e) => setTip(e.target.value)} maxLength={PILOT_TIP_MAX} rows={3} className="mt-1.5" />
            <span className="text-[11px] text-slate-500">A dica não aparece aqui: vai para a equipe, que lê antes de usar.</span>
          </label>
          {tip.trim() ? (
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={quoteConsent} onChange={(e) => setQuoteConsent(e.target.checked)} className="mt-0.5" />
              <span>{PILOT_QUOTE_CONSENT_TEXT}</span>
            </label>
          ) : null}
          {tip.trim() && quoteConsent && !isAuthenticated ? (
            <Input value={quoteName} onChange={(e) => setQuoteName(e.target.value)} maxLength={40} placeholder="Apelido para a citação" className="max-w-xs" />
          ) : null}
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required className="mt-0.5" />
            <span>{PILOT_CONSENT_TEXT}</span>
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={sending || !Object.keys(answers).length} className="rounded-none text-xs uppercase">
              {sending ? "Enviando…" : "Enviar"}
            </Button>
            <Button type="button" size="sm" variant="ghost" className="rounded-none text-xs uppercase" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
          </div>
          {!isAuthenticated ? <p className="text-[11px] text-slate-500">Sem conta, a resposta vale meio voto. Entrando, vale um e você pode atualizar depois.</p> : null}
        </form>
      )}
    </section>
  );
}
