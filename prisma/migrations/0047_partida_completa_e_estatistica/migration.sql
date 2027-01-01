-- Partida do simulador: o que faltava guardar para ela sobreviver inteira a um reinício do servidor.
-- Sem o modo, uma ranqueada interrompida por um deploy voltava como casual e não contava no rating.
ALTER TABLE "SimulatorMatch" ADD COLUMN "setup" JSONB;
ALTER TABLE "SimulatorMatch" ADD COLUMN "progress" JSONB;

-- Registro da partida: quem começou (o assento A é só o 1º da fila), arquétipo de cada deck e cartas jogadas por código.
ALTER TABLE "SimulatorMatchLog" ADD COLUMN "firstPlayer" TEXT;
ALTER TABLE "SimulatorMatchLog" ADD COLUMN "archetypeA" TEXT;
ALTER TABLE "SimulatorMatchLog" ADD COLUMN "archetypeB" TEXT;
ALTER TABLE "SimulatorMatchLog" ADD COLUMN "cardsPlayed" JSONB;

-- Quem começou nas partidas antigas: o turno em que a 1ª carta foi baixada (nº de "finishTurn" antes dela) diz de quem era
-- a vez, e o id da peça começa com o assento do dono. Partida sem nenhuma carta baixada fica sem a informação.
UPDATE "SimulatorMatchLog" AS l
SET "firstPlayer" = CASE WHEN d."passes" % 2 = 0 THEN d."seat" WHEN d."seat" = 'A' THEN 'B' ELSE 'A' END
FROM (
  SELECT m."id",
         left(f."value"->>'cardInstanceId', 1) AS "seat",
         (SELECT count(*) FROM jsonb_array_elements(m."actions") WITH ORDINALITY AS t("value", "ord")
           WHERE t."value"->>'kind' = 'finishTurn' AND t."ord" < f."ord") AS "passes"
  FROM "SimulatorMatchLog" AS m
  CROSS JOIN LATERAL (
    SELECT e."value", e."ord" FROM jsonb_array_elements(m."actions") WITH ORDINALITY AS e("value", "ord")
    WHERE e."value"->>'kind' = 'deployCard' ORDER BY e."ord" LIMIT 1
  ) AS f
  WHERE jsonb_typeof(m."actions") = 'array'
) AS d
WHERE l."id" = d."id" AND d."seat" IN ('A', 'B');
