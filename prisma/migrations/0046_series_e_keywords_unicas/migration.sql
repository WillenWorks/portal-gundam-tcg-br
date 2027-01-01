-- Um nome por série e um vocabulário de keywords. Só dados; pode rodar de novo sem mudar nada.

-- 1) Séries: o site oficial escreve a mesma obra de mais de um jeito e cada importação gravou o seu, então o filtro
--    mostrava a série duas vezes e cada opção trazia só parte das cartas. Mesma tabela de src/lib/seriesAliases.json.
CREATE TEMP TABLE "_serie" ("de" text PRIMARY KEY, "para" text NOT NULL);
INSERT INTO "_serie" VALUES
  ('mobile suit gundam iron-blooded orphans', 'Mobile Suit Gundam: Iron-Blooded Orphans'),
  ('mobile suit gundam seed destiny', 'Mobile Suit Gundam SEED Destiny'),
  ('mobile suit gundam: char''s counterattack', 'Mobile Suit Gundam Char''s Counterattack'),
  ('mobile suit gundam: the witch from mercury', 'Mobile Suit Gundam the Witch from Mercury'),
  ('mobile suit gundam uc', 'Mobile Suit Gundam Unicorn'),
  ('mobile suit v gundam', 'Mobile Suit Victory Gundam'),
  ('mobile suit z gundam', 'Mobile Suit Zeta Gundam'),
  ('∀ gundam', 'Turn A Gundam');
UPDATE "CardModel" AS t SET "series" = s."para" FROM "_serie" AS s WHERE lower(t."series") = s."de" AND t."series" <> s."para";
UPDATE "CardModel" AS t SET "sourceTitle" = s."para" FROM "_serie" AS s WHERE lower(t."sourceTitle") = s."de" AND t."sourceTitle" <> s."para";
UPDATE "Card" AS t SET "series" = s."para" FROM "_serie" AS s WHERE lower(t."series") = s."de" AND t."series" <> s."para";
UPDATE "Card" AS t SET "sourceTitle" = s."para" FROM "_serie" AS s WHERE lower(t."sourceTitle") = s."de" AND t."sourceTitle" <> s."para";
UPDATE "CardSet" AS t SET "sourceTitles" = n."titulos"
FROM (
  SELECT c."id", array_agg(u."titulo" ORDER BY u."ordem") AS "titulos"
  FROM "CardSet" AS c
  CROSS JOIN LATERAL (
    SELECT COALESCE(s."para", x."titulo") AS "titulo", min(x."ordem") AS "ordem"
    FROM unnest(c."sourceTitles") WITH ORDINALITY AS x("titulo", "ordem") LEFT JOIN "_serie" AS s ON s."de" = lower(x."titulo")
    GROUP BY 1
  ) AS u
  GROUP BY c."id"
) AS n
WHERE n."id" = t."id" AND n."titulos" IS DISTINCT FROM t."sourceTitles";
DROP TABLE "_serie";

-- 2) Páginas de série repetidas. O texto da Zeta estava em "Z Gundam", que não tem carta; passa para "Zeta Gundam".
--    As repetidas só saem do ar (dá para reativar no admin), e o endereço antigo leva para o atual.
UPDATE "TaxonomyEntry" AS nova
SET "description" = velha."description", "coverImage" = velha."coverImage", "officialUrl" = velha."officialUrl", "metadataJson" = velha."metadataJson", "updatedAt" = now()
FROM "TaxonomyEntry" AS velha
WHERE nova."kind" = 'SOURCE_TITLE' AND nova."name" = 'Mobile Suit Zeta Gundam' AND nova."isActive" AND nova."coverImage" IS NULL
  AND velha."kind" = 'SOURCE_TITLE' AND velha."name" = 'Mobile Suit Z Gundam' AND velha."isActive";
UPDATE "TaxonomyEntry" AS t
SET "isActive" = false, "deletedAt" = now(), "updatedAt" = now()
FROM (VALUES ('Mobile Suit Z Gundam', 'Mobile Suit Zeta Gundam'), ('∀ Gundam', 'Turn A Gundam'), ('Mobile Suit Gundam UC', 'Mobile Suit Gundam Unicorn')) AS r("repetida", "fica")
WHERE t."kind" = 'SOURCE_TITLE' AND t."name" = r."repetida" AND t."isActive"
  AND EXISTS (SELECT 1 FROM "TaxonomyEntry" AS f WHERE f."kind" = 'SOURCE_TITLE' AND f."name" = r."fica" AND f."isActive");

-- 3) Keywords: cartas de spoiler gravavam tudo o que vinha entre colchetes ("Breach 3", "Deploy", "Asemu Asuno") e as
--    lançadas só as 7 de efeito, então "Breach" não achava as de GD07 e "Deploy" só achava as de GD07. Relê o texto de
--    todas com a mesma regra (src/lib/cardKeywordPatterns.json; \y é o \b do Postgres).
CREATE TEMP TABLE "_kw" ("ordem" int PRIMARY KEY, "tipo" text NOT NULL, "nome" text NOT NULL, "padrao" text NOT NULL);
INSERT INTO "_kw" VALUES
  (1,'effect','Repair','\yRepair\s+\d+\y'),
  (2,'effect','Breach','\yBreach\s+\d+\y'),
  (3,'effect','Support','\ySupport\s+\d+\y'),
  (4,'effect','Blocker','\yBlocker\y'),
  (5,'effect','First Strike','\yFirst Strike\y'),
  (6,'effect','High-Maneuver','\yHigh[- ]Man\w+ver\y'),
  (7,'effect','Suppression','\ySuppression\y'),
  (11,'trigger','Burst','[\[【]\s*Burst\s*[\]】]'),
  (12,'trigger','Deploy','[\[【]\s*Deploy\y'),
  (13,'trigger','Attack','[\[【]\s*Attack\s*[\]】]'),
  (14,'trigger','Destroyed','[\[【]\s*Destroyed\s*[\]】]'),
  (15,'trigger','When Paired','[\[【]\s*When Paired'),
  (16,'trigger','During Pair','[\[【]\s*During Pair'),
  (17,'trigger','When Linked','[\[【]\s*When Linked'),
  (18,'trigger','During Link','[\[【]\s*During Link'),
  (19,'trigger','Main','[\[【]\s*Main\s*[\]】]'),
  (20,'trigger','Action','[\[【]\s*Action\s*[\]】]'),
  (21,'trigger','Activate','[\[【]\s*Activate'),
  (22,'trigger','Once per Turn','[\[【]\s*Once per Turn');
DO $$
DECLARE
  tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['CardModel','Card'] LOOP
    EXECUTE format($q$
      WITH lida AS (
        SELECT t."id",
          ARRAY(SELECT k."nome" FROM "_kw" AS k WHERE k."tipo" = 'effect' AND t."texto" ~* k."padrao" ORDER BY k."ordem") AS "efeito",
          ARRAY(SELECT k."nome" FROM "_kw" AS k WHERE k."tipo" = 'trigger' AND t."texto" ~* k."padrao" ORDER BY k."ordem") AS "gatilho"
        FROM (SELECT "id", COALESCE(NULLIF("effectEn", ''), "effectPt") AS "texto" FROM %1$I) AS t
        WHERE t."texto" IS NOT NULL
      )
      UPDATE %1$I AS t SET "keywordTags" = l."efeito", "triggerKeywords" = l."gatilho"
      FROM lida AS l
      WHERE l."id" = t."id" AND (t."keywordTags" IS DISTINCT FROM l."efeito" OR t."triggerKeywords" IS DISTINCT FROM l."gatilho")
    $q$, tabela);
    -- em "effectKeywords" (selos da página da carta) ficam só as de efeito, com o número
    EXECUTE format($q$
      UPDATE %1$I AS t SET "effectKeywords" = ARRAY(
        SELECT x."k" FROM unnest(t."effectKeywords") WITH ORDINALITY AS x("k", "n")
        WHERE x."k" ~ '^(Repair|Breach|Support|Blocker|First Strike|High-Maneuver|Suppression)( \d+)?$' ORDER BY x."n")
      WHERE EXISTS (
        SELECT 1 FROM unnest(t."effectKeywords") AS k
        WHERE k !~ '^(Repair|Breach|Support|Blocker|First Strike|High-Maneuver|Suppression)( \d+)?$')
    $q$, tabela);
  END LOOP;
END $$;
DROP TABLE "_kw";
