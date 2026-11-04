-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "assignedToId" TEXT;

-- CreateIndex
CREATE INDEX "Claim_organizationId_assignedToId_status_idx" ON "Claim"("organizationId", "assignedToId", "status");

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_assignedToId_organizationId_fkey" FOREIGN KEY ("assignedToId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

