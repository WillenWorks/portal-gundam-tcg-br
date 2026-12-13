-- Deckbuilder: maybeboard, categorias personalizadas e ordem manual (src/lib/deck-layout.ts).
-- Fica fora dos DeckItem de propósito: nada que lê os itens (legalidade, meta, simulador) enxerga o maybeboard.
ALTER TABLE "Deck" ADD COLUMN "builderLayout" JSONB;
