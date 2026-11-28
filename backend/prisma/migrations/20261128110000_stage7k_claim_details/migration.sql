-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "referringProviderName" TEXT,
ADD COLUMN     "referringProviderNpi" TEXT,
ADD COLUMN     "referringProviderQualifier" TEXT;

-- AlterTable
ALTER TABLE "ClaimLine" ADD COLUMN     "ndcCode" TEXT,
ADD COLUMN     "ndcQuantity" DECIMAL(12,3),
ADD COLUMN     "ndcUnit" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "billingTaxonomyCode" TEXT;

-- AlterTable
ALTER TABLE "Provider" ADD COLUMN     "taxonomyCode" TEXT;

