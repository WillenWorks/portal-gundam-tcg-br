-- Rulings valem para a carta (CardModel), não para uma impressão (server/rulingCardLink.ts).
-- Só dados: preenche o vínculo das rulings antigas que ficaram apenas com a impressão e por isso não apareciam
-- na página da carta. Não muda o schema nem mexe em quem já tem cardModelId.
UPDATE "Ruling" AS r
SET "cardModelId" = c."cardModelId"
FROM "Card" AS c
WHERE r."cardId" = c."id"
  AND r."cardModelId" IS NULL
  AND c."cardModelId" IS NOT NULL;
