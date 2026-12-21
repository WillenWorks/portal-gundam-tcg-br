/**
 * Rotação de formato por Season.
 *
 * A Bandai ainda não tem rotação oficial no Gundam Card Game; o formato do site é decidido pelo admin:
 * cada Season guarda `legalSetCodes` (coleções legais). Lista vazia = tudo legal (comportamento de antes).
 * Vale para: aviso no deckbuilder, fila ranqueada e eventos que exigem o formato atual.
 *
 * Uma carta está no formato quando QUALQUER impressão dela é de uma coleção legal: o código (ex. GD01-001 →
 * GD01) mais as coleções das reimpressões que o chamador souber (`printSetCodes`). Resource, EX Base,
 * EX Resource e Token nunca saem do formato (mesmo critério de isNonStatsCard).
 */
import { isNonStatsCard } from "./deck-legality.ts";

export interface FormatRule {
  seasonCode: string | null;
  seasonName: string | null;
  /** vazio = sem rotação (tudo legal) */
  legalSetCodes: string[];
}

export const NO_ROTATION: FormatRule = { seasonCode: null, seasonName: null, legalSetCodes: [] };

export interface FormatCard {
  code: string;
  name?: string | null;
  cardType?: string | null;
  /** coleções das impressões conhecidas da carta (reimpressões) */
  printSetCodes?: Array<string | null | undefined>;
}

export interface FormatIssue {
  code: string;
  name: string | null;
  setCode: string;
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toUpperCase();

export function setCodeOf(cardCode: string): string {
  const code = norm(cardCode);
  const dash = code.indexOf("-");
  return dash > 0 ? code.slice(0, dash) : code;
}

export function normalizeLegalSetCodes(codes: unknown): string[] {
  if (!Array.isArray(codes)) return [];
  return [...new Set(codes.map((c) => norm(typeof c === "string" ? c : "")).filter(Boolean))].sort();
}

export function hasRotation(rule: FormatRule | null | undefined): boolean {
  return Boolean(rule && rule.legalSetCodes.length > 0);
}

export function isCardInFormat(card: FormatCard, rule: FormatRule | null | undefined): boolean {
  if (!hasRotation(rule)) return true;
  if (isNonStatsCard({ code: card.code, cardType: card.cardType ?? undefined, name: card.name ?? undefined })) return true;
  const legal = new Set(rule!.legalSetCodes.map(norm));
  const sets = [setCodeOf(card.code), ...(card.printSetCodes ?? []).map(norm)].filter(Boolean);
  return sets.some((s) => legal.has(s));
}

/** cartas do deck fora do formato (uma entrada por código, na ordem em que aparecem) */
export function formatIssues(cards: FormatCard[], rule: FormatRule | null | undefined): FormatIssue[] {
  if (!hasRotation(rule)) return [];
  const seen = new Set<string>();
  const out: FormatIssue[] = [];
  for (const card of cards) {
    const code = norm(card.code);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    if (!isCardInFormat(card, rule)) out.push({ code, name: card.name ?? null, setCode: setCodeOf(code) });
  }
  return out;
}

/** mensagem curta para erro de API ("Deck fora do formato GD07: GD01-001, GD01-002 e mais 3.") */
export function formatIssuesMessage(issues: FormatIssue[], rule: FormatRule | null | undefined, max = 5): string {
  const label = rule?.seasonName || rule?.seasonCode || "atual";
  const shown = issues.slice(0, max).map((i) => i.code).join(", ");
  const more = issues.length > max ? ` e mais ${issues.length - max}` : "";
  return `Deck fora do formato da temporada ${label}: ${shown}${more}.`;
}
