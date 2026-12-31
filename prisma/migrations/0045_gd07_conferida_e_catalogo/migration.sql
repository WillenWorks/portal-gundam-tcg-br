-- Conferência das 74 cartas reveladas de GD07 com a imagem oficial (31/12/2026) e acertos pequenos do catálogo.
-- Só dados. Cada UPDATE exige o valor errado (ou vazio) no banco: carta já corrigida pela versão em inglês não volta atrás.
-- A mesma correção vale para o modelo (CardModel) e para a impressão (Card).

-- 1) Cor: a leitura automática trocou vermelho (moldura magenta) e branco por roxo.
CREATE TEMP TABLE "_cor" ("code" text PRIMARY KEY, "color" text);
INSERT INTO "_cor" VALUES
  ('GD07-038','Red'),('GD07-039','Red'),('GD07-042','Red'),('GD07-043','Red'),('GD07-046','Red'),('GD07-047','Red'),
  ('GD07-048','Red'),('GD07-051','Red'),('GD07-052','Red'),('GD07-054','Red'),('GD07-098','Red'),('GD07-099','Red'),
  ('GD07-117','Red'),('GD07-128','Red'),
  ('GD07-078','White'),('GD07-087','White'),('GD07-091','White'),('GD07-104','White');
UPDATE "CardModel" AS t SET "color" = c."color" FROM "_cor" AS c WHERE t."code" = c."code" AND t."color" = 'Purple' AND t."legalityStatus" = 'preview';
UPDATE "Card" AS t SET "color" = c."color" FROM "_cor" AS c WHERE t."code" = c."code" AND t."color" = 'Purple' AND t."legalityStatus" = 'preview';

-- 2) Bônus de AP/HP dos Pilotos e das Commands com Piloto impresso, que a leitura descartava.
CREATE TEMP TABLE "_piloto" ("code" text PRIMARY KEY, "ap" int, "hp" int, "pilotName" text);
INSERT INTO "_piloto" VALUES
  ('GD07-093',1,2,NULL),('GD07-094',2,1,NULL),('GD07-095',1,2,NULL),('GD07-096',0,3,NULL),('GD07-097',2,1,NULL),
  ('GD07-098',2,2,NULL),('GD07-099',2,1,NULL),('GD07-101',2,1,NULL),('GD07-102',2,1,NULL),('GD07-103',1,2,NULL),
  ('GD07-104',1,2,NULL),('GD07-105',2,1,NULL),
  ('GD07-108',2,0,'Karen Joshua'),('GD07-117',2,0,'Kyral Mekirel'),('GD07-121',1,1,'Soma Peries');
UPDATE "CardModel" AS t SET "ap" = p."ap", "hp" = p."hp", "pilotName" = COALESCE(t."pilotName", p."pilotName") FROM "_piloto" AS p WHERE t."code" = p."code" AND t."ap" IS NULL AND t."hp" IS NULL AND t."legalityStatus" = 'preview';
UPDATE "Card" AS t SET "ap" = p."ap", "hp" = p."hp", "pilotName" = COALESCE(t."pilotName", p."pilotName") FROM "_piloto" AS p WHERE t."code" = p."code" AND t."ap" IS NULL AND t."hp" IS NULL AND t."legalityStatus" = 'preview';
UPDATE "CardModel" SET "nameEn" = 'Senior Noncom' WHERE "code" = 'GD07-108' AND "nameEn" = 'Senior Noncom / Karen Joshua';
UPDATE "Card" SET "nameEn" = 'Senior Noncom' WHERE "code" = 'GD07-108' AND "nameEn" = 'Senior Noncom / Karen Joshua';

-- 3) Traits e Link. "Earth" no Gouf Custom e na arena é a zona, não um trait; a GN-X III não tem Link.
UPDATE "CardModel" SET "traits" = ARRAY['Zeon','Southeast Asian Battlefront'], "trait" = 'Zeon | Southeast Asian Battlefront' WHERE "code" = 'GD07-019' AND 'Earth' = ANY("traits");
UPDATE "Card" SET "traits" = ARRAY['Zeon','Southeast Asian Battlefront'], "trait" = 'Zeon | Southeast Asian Battlefront' WHERE "code" = 'GD07-019' AND 'Earth' = ANY("traits");
UPDATE "CardModel" SET "traits" = ARRAY['Stronghold'], "trait" = 'Stronghold' WHERE "code" = 'GD07-130' AND 'Earth' = ANY("traits");
UPDATE "Card" SET "traits" = ARRAY['Stronghold'], "trait" = 'Stronghold' WHERE "code" = 'GD07-130' AND 'Earth' = ANY("traits");
UPDATE "CardModel" SET "traits" = array_replace("traits", '08th MS Team', 'The 08th MS Team'), "trait" = replace("trait", '| 08th MS Team', '| The 08th MS Team') WHERE "code" = 'GD07-094' AND '08th MS Team' = ANY("traits");
UPDATE "Card" SET "traits" = array_replace("traits", '08th MS Team', 'The 08th MS Team'), "trait" = replace("trait", '| 08th MS Team', '| The 08th MS Team') WHERE "code" = 'GD07-094' AND '08th MS Team' = ANY("traits");
UPDATE "CardModel" SET "linkText" = '[Aina Sakhalin]' WHERE "code" = 'GD07-031' AND "linkText" = '[Aina Sahalin]';
UPDATE "Card" SET "linkText" = '[Aina Sakhalin]' WHERE "code" = 'GD07-031' AND "linkText" = '[Aina Sahalin]';
UPDATE "CardModel" SET "linkText" = NULL WHERE "code" = 'GD07-018' AND "linkText" = '(A-Laws)';
UPDATE "Card" SET "linkText" = NULL WHERE "code" = 'GD07-018' AND "linkText" = '(A-Laws)';

-- 4) Kio Asuno (revelado em japonês): リンク時 é "When Linked", e 自分のLv.4につき é "a cada 4 do seu Lv.".
DO $$
DECLARE
  tabela text;
  en text := E'【Burst】 Add this card to your hand.\n【When Linked】 During this turn, all of your (Earth Federation)/(AGE System) Units get AP+1 for every 4 of your Lv.';
  pt text := E'【Burst】 Adicione esta carta à sua mão.\n【When Linked】 Durante este turno, todas as suas Units (Earth Federation)/(AGE System) recebem AP+1 para cada 4 do seu Lv.';
BEGIN
  FOREACH tabela IN ARRAY ARRAY['CardModel','Card'] LOOP
    EXECUTE format(
      'UPDATE %I SET "effectEn" = $1, "effectPt" = $2,
         "textSectionsJson" = jsonb_build_array(jsonb_build_object(''kind'', ''effect'', ''label'', ''Effect'', ''textEn'', $1, ''textPt'', $2)),
         "triggerKeywords" = array_replace("triggerKeywords", ''When Paired'', ''When Linked''),
         "keywordTags" = array_replace("keywordTags", ''When Paired'', ''When Linked'')
       WHERE "code" = ''GD07-096'' AND "effectEn" LIKE ''%%for each of your Lv.4 units%%''', tabela)
    USING en, pt;
  END LOOP;
END $$;

-- 5) Catálogo: AP 0 gravado como vazio, Piloto das Commands que só estava no texto e aspas quebradas da importação.
UPDATE "CardModel" SET "ap" = 0 WHERE "code" IN ('EB01-013','EB01-052','GD06-032') AND "ap" IS NULL;
UPDATE "Card" SET "ap" = 0 WHERE "code" IN ('EB01-013','EB01-052','GD06-032') AND "ap" IS NULL;
UPDATE "CardModel" SET "pilotName" = btrim(substring("effectEn" from '(?:\[Pilot\]|【Pilot】)\s*\[([^\]]+)\]'))
WHERE "cardType" = 'COMMAND' AND COALESCE("pilotName", '') = '' AND "effectEn" ~ '(\[Pilot\]|【Pilot】)\s*\[[^\]]+\]';
UPDATE "Card" SET "pilotName" = btrim(substring("effectEn" from '(?:\[Pilot\]|【Pilot】)\s*\[([^\]]+)\]'))
WHERE "cardType" = 'COMMAND' AND COALESCE("pilotName", '') = '' AND "effectEn" ~ '(\[Pilot\]|【Pilot】)\s*\[[^\]]+\]';
UPDATE "CardModel" SET "effectEn" = replace("effectEn", ''';Master Gundam''', '"Master Gundam"') WHERE "code" = 'GD05-110';
UPDATE "Card" SET "effectEn" = replace("effectEn", ''';Master Gundam''', '"Master Gundam"') WHERE "code" = 'GD05-110';

DROP TABLE "_cor", "_piloto";
