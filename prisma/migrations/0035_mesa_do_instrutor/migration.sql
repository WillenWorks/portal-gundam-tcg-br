-- Mesa do instrutor: posts de análise só saem com as dicas escritas pela equipe; todo post ganha artigo no site.
ALTER TYPE "SocialPostType" ADD VALUE IF NOT EXISTS 'PILOT_MANUAL';
ALTER TYPE "SocialPostType" ADD VALUE IF NOT EXISTS 'ACADEMY';
ALTER TYPE "SocialPostType" ADD VALUE IF NOT EXISTS 'SPOILER_ANALYSIS';
ALTER TYPE "SocialPostType" ADD VALUE IF NOT EXISTS 'TEST_REPORT';

ALTER TABLE "SocialMediaPost" ADD COLUMN "instructorDraft" TEXT;
ALTER TABLE "SocialMediaPost" ADD COLUMN "instructorText" TEXT;
ALTER TABLE "SocialMediaPost" ADD COLUMN "articleId" TEXT;
