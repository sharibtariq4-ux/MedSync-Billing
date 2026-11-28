-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "claimType" TEXT NOT NULL DEFAULT 'PROFESSIONAL',
ADD COLUMN     "institutional" JSONB;

-- AlterTable
ALTER TABLE "ClaimLine" ADD COLUMN     "revenueCode" TEXT;

