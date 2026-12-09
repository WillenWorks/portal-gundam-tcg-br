-- Relatório de Piloto: formulário da comunidade nas páginas de carta e de deck (arquétipo).
CREATE TABLE "PilotReport" (
    "id" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'review',
    "season" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "tip" TEXT,
    "tipStatus" TEXT,
    "quoteConsent" BOOLEAN NOT NULL DEFAULT false,
    "quoteName" TEXT,
    "userId" TEXT,
    "ipHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PilotReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PilotReport_itemType_itemKey_mode_season_userId_key" ON "PilotReport"("itemType", "itemKey", "mode", "season", "userId");
CREATE INDEX "PilotReport_itemType_itemKey_mode_season_idx" ON "PilotReport"("itemType", "itemKey", "mode", "season");
CREATE INDEX "PilotReport_tipStatus_createdAt_idx" ON "PilotReport"("tipStatus", "createdAt");
