-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "paperForm" JSONB;

-- AlterTable
ALTER TABLE "TimeOff" ADD COLUMN     "decisionNote" TEXT;

-- CreateTable
CREATE TABLE "QueueEntry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "providerId" TEXT,
    "queueDate" TEXT NOT NULL,
    "sortKey" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "source" TEXT NOT NULL DEFAULT 'STAFF',
    "expectedAt" TIMESTAMP(3),
    "note" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calledAt" TIMESTAMP(3),
    "servedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "lastNotice" TEXT,
    "lastNoticeAt" TIMESTAMP(3),
    "statusTokenHash" TEXT,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QueueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueInvite" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QueueInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meeting" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT,
    "providerId" TEXT,
    "title" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "videoProvider" TEXT NOT NULL,
    "roomName" TEXT NOT NULL,
    "joinUrl" TEXT NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QueueEntry_statusTokenHash_key" ON "QueueEntry"("statusTokenHash");

-- CreateIndex
CREATE INDEX "QueueEntry_organizationId_queueDate_status_idx" ON "QueueEntry"("organizationId", "queueDate", "status");

-- CreateIndex
CREATE INDEX "QueueEntry_organizationId_patientId_queueDate_idx" ON "QueueEntry"("organizationId", "patientId", "queueDate");

-- CreateIndex
CREATE UNIQUE INDEX "QueueInvite_tokenHash_key" ON "QueueInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "QueueInvite_organizationId_createdAt_idx" ON "QueueInvite"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Meeting_organizationId_startsAt_idx" ON "Meeting"("organizationId", "startsAt");

-- CreateIndex
CREATE INDEX "Meeting_organizationId_providerId_startsAt_idx" ON "Meeting"("organizationId", "providerId", "startsAt");

-- AddForeignKey
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_providerId_organizationId_fkey" FOREIGN KEY ("providerId", "organizationId") REFERENCES "Provider"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueInvite" ADD CONSTRAINT "QueueInvite_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueInvite" ADD CONSTRAINT "QueueInvite_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_providerId_organizationId_fkey" FOREIGN KEY ("providerId", "organizationId") REFERENCES "Provider"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

