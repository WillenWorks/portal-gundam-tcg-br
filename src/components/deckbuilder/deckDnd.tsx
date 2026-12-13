/**
 * Peças de arrastar e soltar do deckbuilder (@dnd-kit): quem pode ser arrastado (carta da lista, do deck, do
 * maybeboard) e onde pode cair (deck, categoria, maybeboard). A regra do que acontece ao soltar fica na página
 * (DeckbuilderPage → handleDragEnd), que tem o estado do deck.
 *
 * Toda ação de arrastar também tem um botão ou menu equivalente, para teclado e para quem não arrasta.
 */
import type { CSSProperties, ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CardRecord } from "@/modules/core/types";

export type DragSource = "pool" | "deck" | "maybe";
export type DragData = { source: DragSource; cardId: string; card: CardRecord };
/** Onde a carta caiu: área do deck (com a categoria, se for uma), maybeboard, ou em cima de outra carta do deck. */
export type DropData =
  | { kind: "deck"; categoryId: string | null | undefined }
  | { kind: "maybe" }
  | { kind: "deckTile"; cardId: string; categoryId: string | null | undefined };

const dragId = (source: DragSource, cardId: string) => `${source}:${cardId}`;

/** Carta da lista ou do maybeboard: arrasta, mas não se reordena no lugar. */
export function DraggableCard({ source, card, cardId, disabled, children }: { source: "pool" | "maybe"; card: CardRecord; cardId: string; disabled?: boolean; children: ReactNode }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: dragId(source, cardId), data: { source, cardId, card } satisfies DragData, disabled });
  return (
    <div ref={setNodeRef} {...listeners} className={`touch-manipulation ${isDragging ? "opacity-40" : ""}`}>
      {children}
    </div>
  );
}

/** Carta do deck principal: arrasta para outro lugar do deck (reordena), para uma categoria ou para o maybeboard. */
export function SortableDeckCard({ card, cardId, categoryId, children }: { card: CardRecord; cardId: string; categoryId?: string | null; children: ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: dragId("deck", cardId),
    data: { source: "deck", cardId, card, drop: { kind: "deckTile", cardId, categoryId } as DropData } satisfies DragData & { drop: DropData },
  });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  return (
    <div ref={setNodeRef} style={style} {...listeners} className={`touch-manipulation ${isDragging ? "z-10 opacity-40" : ""}`}>
      {children}
    </div>
  );
}

/** Área que recebe cartas (deck inteiro, uma categoria ou o maybeboard), com destaque enquanto algo passa por cima. */
export function DropZone({ id, drop, className = "", activeClassName = "outline outline-2 outline-primary/60 bg-primary/5", children }: { id: string; drop: DropData; className?: string; activeClassName?: string; children: ReactNode }) {
  const { setNodeRef, isOver, active } = useDroppable({ id, data: { drop } });
  return (
    <div ref={setNodeRef} className={`${className} ${isOver && active ? activeClassName : ""}`}>
      {children}
    </div>
  );
}
