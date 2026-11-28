-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "referralSources" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "referralDetail" TEXT,
ADD COLUMN     "referralSource" TEXT;

-- CreateTable
CREATE TABLE "StaffTask" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "assigneeId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "patientId" TEXT,
    "dueDate" TIMESTAMP(3),
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompensationPlan" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "servicePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "serviceBasis" TEXT NOT NULL DEFAULT 'COLLECTED',
    "perVisitAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "productPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "packagePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompensationPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffTask_organizationId_assigneeId_status_idx" ON "StaffTask"("organizationId", "assigneeId", "status");

-- CreateIndex
CREATE INDEX "StaffTask_organizationId_createdById_status_idx" ON "StaffTask"("organizationId", "createdById", "status");

-- CreateIndex
CREATE INDEX "StaffTask_organizationId_patientId_idx" ON "StaffTask"("organizationId", "patientId");

-- CreateIndex
CREATE UNIQUE INDEX "CompensationPlan_userId_key" ON "CompensationPlan"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CompensationPlan_userId_organizationId_key" ON "CompensationPlan"("userId", "organizationId");

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_assigneeId_organizationId_fkey" FOREIGN KEY ("assigneeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_createdById_organizationId_fkey" FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationPlan" ADD CONSTRAINT "CompensationPlan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationPlan" ADD CONSTRAINT "CompensationPlan_userId_organizationId_fkey" FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

