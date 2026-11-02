-- CreateEnum
CREATE TYPE "LicenseVerificationStatus" AS ENUM ('NOT_VERIFIED', 'PENDING', 'VERIFIED', 'EXPIRED', 'FAILED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "city" TEXT,
ADD COLUMN     "claimPrefix" TEXT NOT NULL DEFAULT 'MSC',
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "region" TEXT,
ADD COLUMN     "streetAddress" TEXT;

-- AlterTable
ALTER TABLE "Provider" ADD COLUMN     "licenseNumber" TEXT,
ADD COLUMN     "licenseState" TEXT,
ADD COLUMN     "licenseVerification" "LicenseVerificationStatus" NOT NULL DEFAULT 'NOT_VERIFIED',
ADD COLUMN     "qualifications" TEXT;
