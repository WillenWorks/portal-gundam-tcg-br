-- Um único admin: a conta @admin (do dono do site), com um e-mail que existe, para a recuperação de senha funcionar.
-- A 0043 não mudou nada porque havia dois admins. As contas foram conferidas antes (tarefa admin-conferir).
--   @admin         admin@anaheimhub.com (caixa que não existe) → anaheimhub.lab@gmail.com, continua ADMIN
--   @admin-portal  conta padrão da instalação → USER; os artigos dela ficam como estão
-- A automação publica com o admin mais antigo, então passa a usar @admin.
-- Só dados e sem erro possível: se @admin não estiver como esperado, nada muda e @admin-portal continua ADMIN.
DO $$
DECLARE
  dono text;
BEGIN
  UPDATE "User" SET "email" = 'anaheimhub.lab@gmail.com', "updatedAt" = now()
  WHERE "username" = 'admin' AND "email" = 'admin@anaheimhub.com' AND "role" = 'ADMIN' AND "isActive"
    AND NOT EXISTS (SELECT 1 FROM "User" WHERE lower("email") = 'anaheimhub.lab@gmail.com')
  RETURNING "id" INTO dono;

  IF dono IS NOT NULL THEN
    -- links de redefinição pedidos com o e-mail antigo deixam de valer
    UPDATE "AuthToken" SET "usedAt" = now() WHERE "userId" = dono AND "usedAt" IS NULL;
    -- tokenVersion: encerra as sessões abertas da conta rebaixada
    UPDATE "User" SET "role" = 'USER', "tokenVersion" = "tokenVersion" + 1, "updatedAt" = now()
    WHERE "username" = 'admin-portal' AND "role" = 'ADMIN';
  END IF;
END $$;
