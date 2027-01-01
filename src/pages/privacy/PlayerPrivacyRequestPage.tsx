import { useMemo, useState, type FormEvent } from "react";
import { Link, useSearch } from "wouter";
import { PublicShell } from "@/components/layout/PublicShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { executeRecaptcha } from "@/lib/recaptcha";
import { isHiddenPlayerSlug } from "@/lib/hiddenPlayer";

/** LGPD: quem jogou um torneio pede para o nome sair dos resultados. Não precisa de conta; vira pedido na fila do admin. */
export default function PlayerPrivacyRequestPage() {
  const search = useSearch();
  const initialSlug = useMemo(() => new URLSearchParams(search).get("jogador")?.trim() ?? "", [search]);
  const [slug, setSlug] = useState(initialSlug);
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const cleanSlug = slug.trim().replace(/^.*\/jogadores\//, "").replace(/[/?#].*$/, "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!cleanSlug || isHiddenPlayerSlug(cleanSlug)) {
      setError("Cole o endereço do seu perfil (anaheimhub.com/jogadores/…).");
      return;
    }
    setState("sending");
    setError(null);
    try {
      const recaptchaToken = await executeRecaptcha("PLAYER_PRIVACY").catch(() => null);
      await api.requestPlayerHide({ slug: cleanSlug, contact: contact.trim() || undefined, message: message.trim() || undefined, recaptchaToken });
      setState("sent");
    } catch (err) {
      setState("idle");
      setError(err instanceof Error && err.message ? err.message : "Não deu para enviar agora. Tente de novo em alguns minutos.");
    }
  }

  return (
    <PublicShell>
      <article className="mx-auto w-full max-w-2xl px-4 py-10 text-sm leading-7 text-slate-300 md:py-14 light:text-slate-700">
        <p className="text-xs uppercase tracking-[0.24em] text-slate-400">Privacidade · LGPD</p>
        <h1 className="mt-3 font-heading text-3xl uppercase text-white md:text-4xl light:text-slate-900">Ocultar meu nome nos resultados</h1>
        <p className="mt-4">
          Os resultados de torneio do portal vêm das listas públicas dos organizadores. Se o perfil é seu e você não quer o seu nome
          aqui, faça o pedido abaixo. Depois de conferido, o nome vira <strong>“Jogador oculto”</strong> em todos os resultados, o perfil
          sai do ar e as próximas importações mantêm o nome oculto. A colocação e a lista de cartas continuam nas estatísticas, sem
          identificar ninguém.
        </p>

        {state === "sent" ? (
          <div className="mt-8 rounded border border-emerald-400/40 bg-emerald-400/10 p-5 text-emerald-100 light:text-emerald-900">
            <p className="font-semibold">Pedido recebido.</p>
            <p className="mt-2">
              A equipe confere e oculta o nome, em geral em poucos dias. Se você deixou um contato, avisamos por lá quando terminar.
            </p>
            <p className="mt-3">
              <Link href="/torneios" className="text-primary underline">Voltar aos torneios</Link>
            </p>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-8 space-y-5">
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Seu perfil</span>
              <Input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="anaheimhub.com/jogadores/seu-nome"
                required
                maxLength={200}
                className="mt-1.5"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Contato para resposta (opcional)</span>
              <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="e-mail, Discord ou Instagram" maxLength={200} className="mt-1.5" />
            </label>
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Mensagem (opcional)</span>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Ex.: também apareço como “Fulano B.” no torneio de março."
                maxLength={2000}
                rows={4}
                className="mt-1.5"
              />
            </label>
            {error ? <p className="rounded border border-red-400/40 bg-red-400/10 p-3 text-red-200 light:text-red-800">{error}</p> : null}
            <Button type="submit" disabled={state === "sending"} className="rounded-none uppercase tracking-[0.14em]">
              {state === "sending" ? "Enviando…" : "Pedir para ocultar"}
            </Button>
            <p className="text-xs text-slate-500">
              Guardamos só o perfil indicado, o contato e a mensagem que você escrever. Mais detalhes na{" "}
              <Link href="/privacidade" className="text-primary underline">Política de Privacidade</Link>. Também dá para pedir por e-mail:
              anaheimhub.lab@gmail.com.
            </p>
          </form>
        )}
      </article>
    </PublicShell>
  );
}
