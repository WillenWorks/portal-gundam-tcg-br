/**
 * Organização do deck no deckbuilder: maybeboard, categorias personalizadas e ordem manual.
 *
 * Fica num campo à parte do deck (Deck.builderLayout, JSON), e não nos DeckItem: assim o maybeboard
 * nunca entra na contagem, na legalidade, nas estatísticas, no simulador, nas exportações nem nas
 * análises de meta, que só leem os itens. O servidor e o navegador passam tudo por sanitizeDeckLayout.
 *
 * Chaves por carta são o id da impressão (Card), o mesmo cardId dos itens do deck.
 */

export type DeckLayoutMaybeEntry = { cardId: string; quantity: number };
export type DeckLayoutCategory = { id: string; name: string };
export type DeckLayout = {
  /** cartas guardadas como opção, fora do deck */
  maybe: DeckLayoutMaybeEntry[];
  /** categorias criadas pelo jogador, na ordem de exibição */
  categories: DeckLayoutCategory[];
  /** carta (cardId) → categoria (id); carta sem entrada fica em "Sem categoria" */
  assign: Record<string, string>;
  /** ordem manual das cartas do deck (cardId); carta fora da lista vai para o fim */
  order: string[];
};

export const MAX_MAYBE_LINES = 100;
export const MAX_MAYBE_COPIES = 10;
export const MAX_CATEGORIES = 20;
export const MAX_CATEGORY_NAME = 40;
export const MAX_ORDER_LENGTH = 300;
const MAX_ID_LENGTH = 64;

export function emptyDeckLayout(): DeckLayout {
  return { maybe: [], categories: [], assign: {}, order: [] };
}

export function isDeckLayoutEmpty(layout: DeckLayout | null | undefined): boolean {
  return !layout || (!layout.maybe.length && !layout.categories.length && !Object.keys(layout.assign).length && !layout.order.length);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= MAX_ID_LENGTH;
}

/** Limpa o que veio de fora (corpo da requisição, rascunho no navegador, banco antigo). Nunca lança. */
export function sanitizeDeckLayout(raw: unknown): DeckLayout {
  const layout = emptyDeckLayout();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return layout;
  const data = raw as Record<string, unknown>;

  const maybe = new Map<string, number>();
  for (const item of Array.isArray(data.maybe) ? data.maybe : []) {
    if (!item || typeof item !== "object") continue;
    const { cardId, quantity } = item as Record<string, unknown>;
    if (!isId(cardId) || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue;
    if (!maybe.has(cardId) && maybe.size >= MAX_MAYBE_LINES) continue;
    maybe.set(cardId, Math.min(MAX_MAYBE_COPIES, (maybe.get(cardId) ?? 0) + quantity));
  }
  layout.maybe = [...maybe].map(([cardId, quantity]) => ({ cardId, quantity }));

  const categoryIds = new Set<string>();
  for (const item of Array.isArray(data.categories) ? data.categories : []) {
    if (layout.categories.length >= MAX_CATEGORIES) break;
    if (!item || typeof item !== "object") continue;
    const { id, name } = item as Record<string, unknown>;
    if (!isId(id) || categoryIds.has(id) || typeof name !== "string") continue;
    const clean = name.replace(/\s+/g, " ").trim().slice(0, MAX_CATEGORY_NAME);
    if (!clean) continue;
    categoryIds.add(id);
    layout.categories.push({ id, name: clean });
  }

  if (data.assign && typeof data.assign === "object" && !Array.isArray(data.assign)) {
    for (const [cardId, categoryId] of Object.entries(data.assign as Record<string, unknown>)) {
      if (Object.keys(layout.assign).length >= MAX_ORDER_LENGTH) break;
      if (isId(cardId) && typeof categoryId === "string" && categoryIds.has(categoryId)) layout.assign[cardId] = categoryId;
    }
  }

  const seen = new Set<string>();
  for (const cardId of Array.isArray(data.order) ? data.order : []) {
    if (layout.order.length >= MAX_ORDER_LENGTH) break;
    if (!isId(cardId) || seen.has(cardId)) continue;
    seen.add(cardId);
    layout.order.push(cardId);
  }
  return layout;
}

/** Tira da organização as cartas que saíram do deck (ordem e categoria), sem mexer no maybeboard. */
export function pruneDeckLayout(layout: DeckLayout, deckCardIds: Iterable<string>): DeckLayout {
  const ids = new Set(deckCardIds);
  const order = layout.order.filter((id) => ids.has(id));
  const assign = Object.fromEntries(Object.entries(layout.assign).filter(([id]) => ids.has(id)));
  if (order.length === layout.order.length && Object.keys(assign).length === Object.keys(layout.assign).length) return layout;
  return { ...layout, order, assign };
}

/** Ordena pelas posições manuais; cartas sem posição mantêm a ordem em que vieram, no fim. */
export function applyManualOrder<T>(rows: T[], order: string[], keyOf: (row: T) => string): T[] {
  if (!order.length) return rows;
  const position = new Map(order.map((id, index) => [id, index]));
  return rows
    .map((row, index) => ({ row, index, pos: position.get(keyOf(row)) }))
    .sort((a, b) => {
      if (a.pos !== undefined && b.pos !== undefined) return a.pos - b.pos;
      if (a.pos !== undefined) return -1;
      if (b.pos !== undefined) return 1;
      return a.index - b.index;
    })
    .map((item) => item.row);
}

/** Nova ordem depois de soltar `activeId` no lugar de `overId` (ids na ordem exibida hoje). */
export function moveInOrder(visibleIds: string[], activeId: string, overId: string): string[] {
  const from = visibleIds.indexOf(activeId);
  const to = visibleIds.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return visibleIds;
  const next = [...visibleIds];
  next.splice(from, 1);
  next.splice(to, 0, activeId);
  return next;
}

export type CategoryGroup<T> = { id: string | null; name: string; rows: T[] };

/** Agrupa pelas categorias do jogador (na ordem delas) e põe o resto em "Sem categoria", no fim. */
export function groupByCategory<T>(rows: T[], layout: DeckLayout, keyOf: (row: T) => string, uncategorizedName: string): CategoryGroup<T>[] {
  const groups: CategoryGroup<T>[] = layout.categories.map((category) => ({ id: category.id, name: category.name, rows: [] }));
  const byId = new Map(groups.map((group) => [group.id, group]));
  const rest: CategoryGroup<T> = { id: null, name: uncategorizedName, rows: [] };
  for (const row of rows) {
    const categoryId = layout.assign[keyOf(row)];
    (categoryId ? byId.get(categoryId) ?? rest : rest).rows.push(row);
  }
  return [...groups, rest];
}

export function setCardCategory(layout: DeckLayout, cardId: string, categoryId: string | null): DeckLayout {
  const assign = { ...layout.assign };
  if (categoryId && layout.categories.some((category) => category.id === categoryId)) assign[cardId] = categoryId;
  else delete assign[cardId];
  return { ...layout, assign };
}

export function addCategory(layout: DeckLayout, name: string, id: string): DeckLayout {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, MAX_CATEGORY_NAME);
  if (!clean || layout.categories.length >= MAX_CATEGORIES) return layout;
  return { ...layout, categories: [...layout.categories, { id, name: clean }] };
}

export function renameCategory(layout: DeckLayout, id: string, name: string): DeckLayout {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, MAX_CATEGORY_NAME);
  if (!clean) return layout;
  return { ...layout, categories: layout.categories.map((category) => (category.id === id ? { ...category, name: clean } : category)) };
}

/** Apaga a categoria; as cartas dela voltam para "Sem categoria" (continuam no deck). */
export function removeCategory(layout: DeckLayout, id: string): DeckLayout {
  return {
    ...layout,
    categories: layout.categories.filter((category) => category.id !== id),
    assign: Object.fromEntries(Object.entries(layout.assign).filter(([, categoryId]) => categoryId !== id)),
  };
}

export function moveCategory(layout: DeckLayout, id: string, delta: -1 | 1): DeckLayout {
  const index = layout.categories.findIndex((category) => category.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= layout.categories.length) return layout;
  const categories = [...layout.categories];
  [categories[index], categories[target]] = [categories[target], categories[index]];
  return { ...layout, categories };
}

export function maybeQuantity(layout: DeckLayout, cardId: string): number {
  return layout.maybe.find((entry) => entry.cardId === cardId)?.quantity ?? 0;
}

/** Soma (delta > 0) ou tira (delta < 0) cópias do maybeboard; a linha some ao chegar a zero. */
export function changeMaybe(layout: DeckLayout, cardId: string, delta: number): DeckLayout {
  const current = maybeQuantity(layout, cardId);
  const next = Math.max(0, Math.min(MAX_MAYBE_COPIES, current + delta));
  if (next === current) return layout;
  if (!current && layout.maybe.length >= MAX_MAYBE_LINES) return layout;
  const maybe = current
    ? layout.maybe.map((entry) => (entry.cardId === cardId ? { ...entry, quantity: next } : entry)).filter((entry) => entry.quantity > 0)
    : [...layout.maybe, { cardId, quantity: next }];
  return { ...layout, maybe };
}

/** Id curto para categoria nova (só precisa ser único dentro do deck). */
export function newCategoryId(existing: DeckLayoutCategory[]): string {
  const ids = new Set(existing.map((category) => category.id));
  for (let n = existing.length + 1; ; n += 1) {
    const id = `c${n}`;
    if (!ids.has(id)) return id;
  }
}
