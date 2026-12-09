import { CardMarkdown } from "@/components/articles/CardMarkdown";

/** Nota do instrutor no artigo: o texto escrito por uma pessoa da equipe (as "Dicas de jogadas" dos posts).
 *  Visual de folha de caderno, o mesmo da identidade do Instagram: separa o que é experiência de mesa do que é dado. */
export function InstructorNote({ note }: { note: string }) {
  const text = note.trim();
  if (!text) return null;
  return (
    <aside
      aria-label="Nota do instrutor"
      className="relative border border-amber-900/20 bg-[#f4f0e6] py-5 pl-10 pr-5 text-slate-900 shadow-sm"
      style={{ backgroundImage: "repeating-linear-gradient(to bottom, transparent 0 27px, rgba(30,64,175,0.12) 27px 28px)" }}
    >
      <span aria-hidden className="absolute bottom-0 left-6 top-0 w-px bg-red-500/60" />
      <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.2em] text-red-700">Nota do instrutor</p>
      <div className="instructor-note text-[15px] leading-7">
        <CardMarkdown content={text} />
      </div>
    </aside>
  );
}
