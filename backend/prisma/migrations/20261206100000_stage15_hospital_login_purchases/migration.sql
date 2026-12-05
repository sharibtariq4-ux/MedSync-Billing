-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "loginActivitySeenAt" TIMESTAMP(3),
ADD COLUMN     "whatsappNumber" TEXT;

-- AlterTable
ALTER TABLE "PackagePlan" ADD COLUMN     "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "maxAdmins" INTEGER DEFAULT 1,
ADD COLUMN     "portals" "UserRole"[] DEFAULT ARRAY['ADMIN', 'DOCTOR', 'RECEPTIONIST', 'BILLING_SPECIALIST', 'PATIENT']::"UserRole"[];

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "maxBillers" INTEGER,
ADD COLUMN     "maxDoctors" INTEGER,
ADD COLUMN     "maxPatientsPerMonth" INTEGER,
ADD COLUMN     "maxReceptionists" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "tempPasswordExpiresAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "planType" "AccountType" NOT NULL,
    "cycle" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerRef" TEXT,
    "hospitalName" TEXT NOT NULL,
    "buyerEmail" TEXT NOT NULL,
    "buyerPhone" TEXT NOT NULL,
    "organizationId" TEXT,
    "adminUserId" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "name" TEXT NOT NULL,
    "memberCode" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Purchase_createdAt_idx" ON "Purchase"("createdAt");

-- CreateIndex
CREATE INDEX "LoginEvent_organizationId_createdAt_idx" ON "LoginEvent"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoginEvent" ADD CONSTRAINT "LoginEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Stage 15: plan names, portals and features. Prices are left as they are (set them in the Admin Panel).
UPDATE "PackagePlan" SET "name" = 'Single Doctor', "maxAdmins" = 0,
  "portals" = ARRAY['DOCTOR', 'PATIENT']::"UserRole"[],
  "features" = ARRAY['EMAIL_SHARING', 'QR_CODES', 'LOGIN_ACTIVITY']
  WHERE "type" = 'SOLO_DOCTOR';
UPDATE "PackagePlan" SET "name" = 'Clinic', "maxAdmins" = 1,
  "portals" = ARRAY['ADMIN', 'DOCTOR', 'RECEPTIONIST', 'BILLING_SPECIALIST', 'PATIENT']::"UserRole"[],
  "features" = ARRAY['EMAIL_SHARING', 'WHATSAPP_SHARING', 'QR_CODES', 'LOGIN_ACTIVITY']
  WHERE "type" = 'SMALL_PRACTICE';
UPDATE "PackagePlan" SET "name" = 'Hospital', "maxAdmins" = 1,
  "portals" = ARRAY['ADMIN', 'DOCTOR', 'RECEPTIONIST', 'BILLING_SPECIALIST', 'PATIENT']::"UserRole"[],
  "features" = ARRAY['EMAIL_SHARING', 'WHATSAPP_SHARING', 'QR_CODES', 'LOGIN_ACTIVITY']
  WHERE "type" = 'HOSPITAL';
UPDATE "PackagePlan" SET "maxAdmins" = 0,
  "portals" = ARRAY['BILLING_SPECIALIST']::"UserRole"[],
  "features" = ARRAY['EMAIL_SHARING', 'LOGIN_ACTIVITY']
  WHERE "type" = 'BILLING_AGENCY';

-- An account's limit for a role: its own (set by the Super Admin) or else its package's. NULL = no limit.
CREATE OR REPLACE FUNCTION medsync_limit(org_id text, what text) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT CASE what
    WHEN 'DOCTOR' THEN coalesce(s."maxDoctors", p."maxDoctors")
    WHEN 'RECEPTIONIST' THEN coalesce(s."maxReceptionists", p."maxReceptionists")
    WHEN 'BILLING_SPECIALIST' THEN coalesce(s."maxBillers", p."maxBillers")
    WHEN 'PATIENT' THEN coalesce(s."maxPatientsPerMonth", p."maxPatientsPerMonth")
  END
  FROM "Organization" o
  JOIN "PackagePlan" p ON p."type" = o."accountType"
  LEFT JOIN "Subscription" s ON s."organizationId" = o."id"
  WHERE o."id" = org_id
$$;

CREATE OR REPLACE FUNCTION medsync_user_rules() RETURNS trigger LANGUAGE plpgsql AS $function$
DECLARE
  account_type text;
  allowed integer;
  used integer;
BEGIN
  -- Staff get an ID when they become active, and a new one if their role changes.
  IF NEW."primaryUserId" IS NULL AND NEW."role" <> 'PATIENT' THEN
    IF TG_OP = 'UPDATE' THEN
      IF OLD."role" <> NEW."role" AND NEW."memberCode" IS NOT DISTINCT FROM OLD."memberCode" THEN
        NEW."memberCode" := NULL;
      END IF;
    END IF;
    IF NEW."memberCode" IS NULL AND NEW."status" = 'ACTIVE' THEN
      NEW."memberCode" := medsync_next_id(NEW."role"::text);
    END IF;
  END IF;

  IF NEW."primaryUserId" IS NULL THEN
    NEW."loginEmail" := lower(NEW."email");
    NEW."loginId" := NEW."memberCode";
  ELSE
    NEW."loginEmail" := NULL;
    NEW."loginId" := NULL;
  END IF;

  IF NEW."status" = 'ACTIVE' AND NEW."viaAgencyId" IS NULL AND NEW."role" IN ('DOCTOR', 'RECEPTIONIST', 'BILLING_SPECIALIST') THEN
    IF TG_OP = 'UPDATE' THEN
      IF OLD."status" = 'ACTIVE' AND OLD."role" = NEW."role" AND OLD."organizationId" = NEW."organizationId" AND OLD."viaAgencyId" IS NULL THEN
        RETURN NEW;
      END IF;
    END IF;
    account_type := medsync_lock_account(NEW."organizationId");
    allowed := medsync_limit(NEW."organizationId", NEW."role"::text);
    IF allowed IS NOT NULL THEN
      SELECT count(*) INTO used FROM "User"
        WHERE "organizationId" = NEW."organizationId" AND "role" = NEW."role" AND "status" = 'ACTIVE'
          AND "viaAgencyId" IS NULL AND "id" <> NEW."id";
      IF used >= allowed THEN
        RAISE EXCEPTION 'MEDSYNC_LIMIT:%', NEW."role";
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION medsync_patient_rules() RETURNS trigger LANGUAGE plpgsql AS $function$
DECLARE
  account_type text;
  account_code text;
  main_user text;
  allowed integer;
  used integer;
  zone text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    account_type := medsync_lock_account(NEW."organizationId");
    allowed := medsync_limit(NEW."organizationId", 'PATIENT');
    IF allowed IS NOT NULL THEN
      SELECT "timezone" INTO zone FROM "Organization" WHERE "id" = NEW."organizationId";
      -- "createdAt" holds UTC without a time zone; the month is the hospital's own.
      SELECT count(*) INTO used FROM "Patient"
        WHERE "organizationId" = NEW."organizationId"
          AND "createdAt" >= ((date_trunc('month', now() AT TIME ZONE zone) AT TIME ZONE zone) AT TIME ZONE 'UTC');
      IF used >= allowed THEN
        RAISE EXCEPTION 'MEDSYNC_LIMIT:PATIENT';
      END IF;
    END IF;
  END IF;

  -- A merged duplicate gives up its ID, because the chart that's kept may use the same one.
  IF NEW."mergedIntoId" IS NOT NULL THEN
    NEW."memberCode" := NULL;
    RETURN NEW;
  END IF;
  IF NEW."memberCode" IS NULL AND NEW."userId" IS NULL THEN
    NEW."memberCode" := medsync_next_id('PATIENT');
  END IF;

  IF NEW."userId" IS NOT NULL THEN
    SELECT coalesce(u."primaryUserId", u."id"), coalesce(p."memberCode", u."memberCode")
      INTO main_user, account_code
      FROM "User" u LEFT JOIN "User" p ON p."id" = u."primaryUserId"
      WHERE u."id" = NEW."userId";
    IF account_code IS NULL THEN
      IF NEW."memberCode" IS NULL THEN NEW."memberCode" := medsync_next_id('PATIENT'); END IF;
      UPDATE "User" SET "memberCode" = NEW."memberCode" WHERE "id" = main_user OR "primaryUserId" = main_user;
    ELSIF NEW."memberCode" IS DISTINCT FROM account_code THEN
      -- The person already has an ID. Keep this chart's printed ID working for sign-in.
      IF NEW."memberCode" IS NOT NULL THEN
        INSERT INTO "MemberIdAlias" ("code", "userId") VALUES (NEW."memberCode", main_user) ON CONFLICT ("code") DO NOTHING;
      END IF;
      NEW."memberCode" := account_code;
    END IF;
  END IF;
  RETURN NEW;
END $function$;
