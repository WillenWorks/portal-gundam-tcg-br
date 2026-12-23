-- Aponta a conta de admin para anaheimhub.lab@gmail.com (conta de serviço do projeto, controlada pelo Willen), para
-- que a recuperação de senha por e-mail (/api/auth/forgot-password) chegue a uma caixa que é dele. Só dados.
--
-- Defensiva: nunca gera erro (não derruba o `prisma migrate deploy`) e é idempotente.
--  - Se já existe conta com esse e-mail (qualquer caixa/maiúsculas): garante que seja ADMIN ativo.
--  - Senão, e havendo exatamente UM admin: troca o e-mail dele para o alvo.
--  - 0 ou mais de um admin: não faz nada (ambíguo), para não mexer na conta errada.
-- O e-mail é guardado em minúsculas, como o login espera (o forgot-password compara em minúsculas).
DO $$
DECLARE
  alvo text := 'anaheimhub.lab@gmail.com';
  conta_id text;
  qtd_admin int;
BEGIN
  SELECT id INTO conta_id FROM "User" WHERE lower(email) = alvo LIMIT 1;
  IF conta_id IS NOT NULL THEN
    UPDATE "User" SET role = 'ADMIN', "isActive" = true, email = alvo
    WHERE id = conta_id AND (role <> 'ADMIN' OR "isActive" = false OR email <> alvo);
    RAISE NOTICE 'admin-email: conta % já existia com esse e-mail; garantido ADMIN ativo', conta_id;
  ELSE
    SELECT count(*) INTO qtd_admin FROM "User" WHERE role = 'ADMIN';
    IF qtd_admin = 1 THEN
      UPDATE "User" SET email = alvo WHERE role = 'ADMIN';
      RAISE NOTICE 'admin-email: e-mail do único admin trocado para o alvo';
    ELSE
      RAISE NOTICE 'admin-email: % admins e nenhuma conta com o e-mail alvo; nada alterado (ambíguo)', qtd_admin;
    END IF;
  END IF;
END $$;
