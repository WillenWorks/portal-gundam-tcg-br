/* Editor do popup de visão única (SitePopup.tsx) no Painel do admin. Trocar o "id da campanha" faz o popup aparecer
 * de novo para todo mundo; manter o id e só corrigir o texto não reabre para quem já viu. */
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { SitePopupConfig } from "@/lib/api";

const EMPTY: SitePopupConfig = { active: false, id: "", title: "", message: "" };

export function AdminPopupEditor({
  value,
  onChange,
  onSave,
  saving,
}: {
  value: SitePopupConfig | undefined;
  onChange: (next: SitePopupConfig) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const popup = value ?? EMPTY;
  const set = (patch: Partial<SitePopupConfig>) => onChange({ ...popup, ...patch });
  const field = (label: string, key: keyof SitePopupConfig, placeholder: string) => (
    <div>
      <label className="mb-1 block font-mono text-xs uppercase text-slate-400">{label}</label>
      <Input value={String(popup[key] ?? "")} onChange={(e) => set({ [key]: e.target.value } as Partial<SitePopupConfig>)} placeholder={placeholder} className="rounded-none text-xs" />
    </div>
  );

  return (
    <Card className="panel-cut rounded-none surface-panel border-white/10" data-testid="admin-popup-editor">
      <CardContent className="space-y-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-heading text-xl uppercase text-white">
              <Sparkles className="size-5 text-amber-400" /> Popup de visão única
            </h3>
            <p className="text-xs text-slate-400">
              Aparece uma vez por navegador, 1 segundo depois de abrir o site (fora da partida, do admin e do login). Para mostrar de novo a todos, troque o id da campanha.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs uppercase text-slate-400">
            Ativo <Switch checked={popup.active} onCheckedChange={(active) => set({ active })} aria-label="Popup ativo" />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            {field("Id da campanha", "id", "Ex: ranqueada-beta-2026-12")}
            {field("Selo", "badge", "Ex: Novidade · Beta")}
            {field("Título", "title", "Ex: A ranqueada abriu!")}
            <div>
              <label className="mb-1 block font-mono text-xs uppercase text-slate-400">Texto (linha em branco separa parágrafos)</label>
              <Textarea value={popup.message} onChange={(e) => set({ message: e.target.value })} className="min-h-[140px] rounded-none text-xs" />
            </div>
          </div>
          <div className="space-y-3">
            {field("Botão principal: link", "link", "Ex: /simulador")}
            {field("Botão principal: texto", "linkText", "Ex: Jogar a ranqueada")}
            {field("Botão secundário: link", "secondaryLink", "Ex: /articles/…")}
            {field("Botão secundário: texto", "secondaryLinkText", "Ex: Como funciona")}
          </div>
        </div>

        <div className="flex justify-end border-t border-white/10 pt-4">
          <Button onClick={onSave} disabled={saving} className="rounded-none bg-primary text-xs font-semibold uppercase tracking-wider text-primary-foreground hover:bg-primary/90">
            {saving ? "Salvando..." : "Salvar popup"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default AdminPopupEditor;
