/* Rotação por Season (src/lib/format-rotation.ts): o admin escolhe as coleções legais no formato desta Season.
 * Nenhuma marcada = tudo legal (sem rotação). */
import { normalizeLegalSetCodes } from "@/lib/format-rotation";

export interface SeasonFormatPickerSet {
  code: string;
  nameEn?: string | null;
  namePt?: string | null;
  isActive?: boolean;
}

export function SeasonFormatPicker({
  sets,
  value,
  onChange,
}: {
  sets: SeasonFormatPickerSet[];
  value: string[];
  onChange: (codes: string[]) => void;
}) {
  const selected = new Set(value);
  const visible = [...sets].filter((s) => s.isActive !== false).sort((a, b) => a.code.localeCompare(b.code));
  const toggle = (code: string) => {
    const next = new Set(selected);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    onChange(normalizeLegalSetCodes([...next]));
  };

  return (
    <fieldset className="space-y-2 border border-white/10 p-3" aria-label="Coleções legais no formato">
      <legend className="px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">Formato (rotação)</legend>
      <p className="text-xs text-slate-500">
        {value.length
          ? `${value.length} coleção(ões) legal(is). Cartas de outras coleções ficam fora do formato quando esta for a temporada atual.`
          : "Nenhuma marcada: tudo é legal (sem rotação)."}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {visible.map((s) => {
          const on = selected.has(s.code.toUpperCase());
          return (
            <button
              key={s.code}
              type="button"
              aria-pressed={on}
              title={s.namePt || s.nameEn || s.code}
              onClick={() => toggle(s.code.toUpperCase())}
              className={`border px-2 py-1 font-mono text-[11px] transition-colors ${
                on ? "border-primary bg-primary/20 text-white" : "border-white/15 text-slate-400 hover:border-primary/50"
              }`}
            >
              {s.code}
            </button>
          );
        })}
      </div>
      {value.length ? (
        <button type="button" onClick={() => onChange([])} className="text-[11px] text-slate-500 underline hover:text-slate-300">
          Limpar (voltar a tudo legal)
        </button>
      ) : null}
    </fieldset>
  );
}

export default SeasonFormatPicker;
