-- GD07 entrou no banco pelos spoilers, com o código no lugar do nome e sem data. Só dados: nome e lançamento do site
-- oficial em inglês. Cada campo só é preenchido se ainda estiver vazio/provisório: edição feita no painel fica.
UPDATE "CardSet"
SET "nameEn" = 'Blazing Fist', "updatedAt" = now()
WHERE "code" = 'GD07' AND "nameEn" = 'GD07';

UPDATE "CardSet"
SET "releaseDate" = '2027-01-29 12:00:00', "updatedAt" = now()
WHERE "code" = 'GD07' AND "releaseDate" IS NULL;
