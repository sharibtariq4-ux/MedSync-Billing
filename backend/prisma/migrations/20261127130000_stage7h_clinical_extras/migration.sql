-- AlterTable
ALTER TABLE "Encounter" ADD COLUMN     "cosignRequestedAt" TIMESTAMP(3),
ADD COLUMN     "cosignedAt" TIMESTAMP(3),
ADD COLUMN     "cosignerId" TEXT;

-- AlterTable
ALTER TABLE "Provider" ADD COLUMN     "supervisorProviderId" TEXT;

-- CreateTable
CREATE TABLE "NotePhrase" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ownerId" TEXT,
    "shortcut" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotePhrase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "guardianId" TEXT NOT NULL,
    "relationship" TEXT NOT NULL DEFAULT 'CHILD',
    "portalAccess" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FamilyLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotePhrase_organizationId_ownerId_idx" ON "NotePhrase"("organizationId", "ownerId");

-- CreateIndex
CREATE INDEX "FamilyLink_organizationId_guardianId_idx" ON "FamilyLink"("organizationId", "guardianId");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyLink_patientId_guardianId_key" ON "FamilyLink"("patientId", "guardianId");

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_cosignerId_organizationId_fkey" FOREIGN KEY ("cosignerId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotePhrase" ADD CONSTRAINT "NotePhrase_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyLink" ADD CONSTRAINT "FamilyLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyLink" ADD CONSTRAINT "FamilyLink_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyLink" ADD CONSTRAINT "FamilyLink_guardianId_organizationId_fkey" FOREIGN KEY ("guardianId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

