-- Artigo: nota do instrutor (texto humano em destaque) e marca de texto gerado por modelo sem revisão.
-- Artigo `aiDraft` sem nota fica `noindex` (src/lib/seoRules.ts → articleIsIndexable).
ALTER TABLE "Post" ADD COLUMN "aiDraft" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Post" ADD COLUMN "instructorNote" TEXT;

-- Os spoilers já publicados foram escritos pelo modelo (server/services/spoilerService.ts).
UPDATE "Post" SET "aiDraft" = true WHERE 'spoiler' = ANY("tags");
