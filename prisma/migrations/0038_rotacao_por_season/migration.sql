-- Rotação por Season (src/lib/format-rotation.ts): coleções legais escolhidas pelo admin em cada Season.
-- Vazio = tudo legal, então nada muda para quem já usa o site até o admin preencher a lista.
ALTER TABLE "Season" ADD COLUMN     "legalSetCodes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Evento pode exigir deck no formato da Season atual.
ALTER TABLE "HostedEvent" ADD COLUMN     "requireCurrentFormat" BOOLEAN NOT NULL DEFAULT false;
