-- CreateTable
CREATE TABLE "KnowledgeCache" (
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "documents" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeCache_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "KnowledgeCache_expiresAt_idx" ON "KnowledgeCache"("expiresAt");

