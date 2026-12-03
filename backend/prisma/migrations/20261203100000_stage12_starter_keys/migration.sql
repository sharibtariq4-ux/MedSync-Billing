-- Stage 12: a hospital's shared first sign-in key, and the must-change-password flag.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "StarterKey" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "StarterKey_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StarterKey_organizationId_revokedAt_idx" ON "StarterKey"("organizationId", "revokedAt");

ALTER TABLE "StarterKey" ADD CONSTRAINT "StarterKey_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
