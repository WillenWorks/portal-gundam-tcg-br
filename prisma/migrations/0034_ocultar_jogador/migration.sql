-- LGPD: pedido de ocultação de perfil de jogador e a lista de jogadores ocultos.
CREATE TABLE "HiddenPlayer" (
    "slug" TEXT NOT NULL,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HiddenPlayer_pkey" PRIMARY KEY ("slug")
);

CREATE TABLE "PlayerPrivacyRequest" (
    "id" TEXT NOT NULL,
    "playerSlug" TEXT NOT NULL,
    "playerName" TEXT NOT NULL,
    "contact" TEXT,
    "message" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "ipHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,

    CONSTRAINT "PlayerPrivacyRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PlayerPrivacyRequest_status_createdAt_idx" ON "PlayerPrivacyRequest"("status", "createdAt");
