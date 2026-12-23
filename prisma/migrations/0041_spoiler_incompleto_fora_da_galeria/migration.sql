-- Carta de spoiler sem a revelação completa sai da galeria, do deckbuilder e do simulador (isFullyRevealed em
-- server/services/spoilerExtract.ts). Só dados: volta ao estado de prévia não aprovada (inativa). Quando a imagem
-- completa chegar e for aprovada, a mesma carta é preenchida e ativada.
UPDATE "CardModel"
SET "isActive" = false
WHERE "legalityStatus" = 'preview'
  AND "isActive"
  AND "cardType" <> 'RESOURCE'
  AND (
    "level" IS NULL
    OR "cost" IS NULL
    OR ("cardType" = 'UNIT' AND ("ap" IS NULL OR "hp" IS NULL))
    OR ("cardType" = 'BASE' AND "hp" IS NULL)
    OR ("cardType" IN ('PILOT', 'COMMAND') AND COALESCE("effectEn", '') = '' AND COALESCE("effectPt", '') = '')
  );

UPDATE "Card" AS c
SET "isActive" = false
FROM "CardModel" AS m
WHERE c."cardModelId" = m."id" AND m."legalityStatus" = 'preview' AND NOT m."isActive" AND c."isActive";

-- Coleção criada pelos spoilers que ficou sem nenhuma carta no ar.
UPDATE "CardSet" AS s
SET "isActive" = false
WHERE s."isActive"
  AND s."metadataJson"->>'autoCreatedBy' = 'spoilers'
  AND NOT EXISTS (SELECT 1 FROM "Card" AS c WHERE c."setId" = s."id" AND c."isActive");

-- Artigo da ZZ Gundam: dizia que a carta entrava no catálogo e que trazia o texto em português.
UPDATE "Post"
SET "contentMd" = replace("contentMd",
      'Elas entram no catálogo do Anaheim Hub como **prévia**: os textos podem mudar até a lista oficial em inglês, e nós atualizamos quando ela sair.',
      'A Bandai ainda não mostrou números e efeito, por isso ela só entra no catálogo e no simulador do Anaheim Hub quando a carta completa sair.'),
    "excerpt" = 'Primeira imagem de ZZ Gundam, de GD09. Números e efeito ainda não foram revelados.'
WHERE "slug" = 'spoiler-gd09-001';
