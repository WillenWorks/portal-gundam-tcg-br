-- Ranqueada do simulador (server/rankedRating.ts): Elo por conta e temporada + resultado contado por partida.
-- Só cria tabelas novas; nada existente muda.

-- CreateTable
CREATE TABLE "PlayerRating" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "seasonCode" TEXT NOT NULL,
    "rating" INTEGER NOT NULL DEFAULT 1000,
    "peak" INTEGER NOT NULL DEFAULT 1000,
    "games" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlayerRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankedMatchResult" (
    "matchId" TEXT NOT NULL,
    "seasonCode" TEXT NOT NULL,
    "playerAId" TEXT NOT NULL,
    "playerBId" TEXT NOT NULL,
    "winner" TEXT NOT NULL,
    "ratingABefore" INTEGER NOT NULL,
    "ratingBBefore" INTEGER NOT NULL,
    "deltaA" INTEGER NOT NULL,
    "deltaB" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankedMatchResult_pkey" PRIMARY KEY ("matchId")
);

-- CreateIndex
CREATE INDEX "PlayerRating_seasonCode_rating_idx" ON "PlayerRating"("seasonCode", "rating");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerRating_userId_seasonCode_key" ON "PlayerRating"("userId", "seasonCode");

-- CreateIndex
CREATE INDEX "RankedMatchResult_seasonCode_createdAt_idx" ON "RankedMatchResult"("seasonCode", "createdAt");

-- CreateIndex
CREATE INDEX "RankedMatchResult_playerAId_idx" ON "RankedMatchResult"("playerAId");

-- CreateIndex
CREATE INDEX "RankedMatchResult_playerBId_idx" ON "RankedMatchResult"("playerBId");
