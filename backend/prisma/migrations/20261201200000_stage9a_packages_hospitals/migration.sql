-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('SOLO_DOCTOR', 'HOSPITAL', 'BILLING_AGENCY', 'PLATFORM');

-- DropIndex
DROP INDEX "User_email_key";

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "code" TEXT,
ADD COLUMN     "consultationSaleId" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "accountType" "AccountType" NOT NULL DEFAULT 'HOSPITAL',
ADD COLUMN     "hospitalEmail" TEXT,
ADD COLUMN     "joinCode" TEXT;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "age" INTEGER,
ADD COLUMN     "ageRecordedAt" TIMESTAMP(3),
ADD COLUMN     "fatherName" TEXT,
ADD COLUMN     "memberCode" TEXT,
ADD COLUMN     "nationalIdEncrypted" TEXT;

-- AlterTable
ALTER TABLE "Provider" ADD COLUMN     "consultationFee" DECIMAL(10,2),
ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "experienceYears" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "address" TEXT,
ADD COLUMN     "age" INTEGER,
ADD COLUMN     "ageRecordedAt" TIMESTAMP(3),
ADD COLUMN     "blockedAt" TIMESTAMP(3),
ADD COLUMN     "chatEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "emergencyPhone" TEXT,
ADD COLUMN     "enrollment" JSONB,
ADD COLUMN     "fatherName" TEXT,
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "loginEmail" TEXT,
ADD COLUMN     "loginId" TEXT,
ADD COLUMN     "memberCode" TEXT,
ADD COLUMN     "nationalIdEncrypted" TEXT,
ADD COLUMN     "primaryUserId" TEXT,
ADD COLUMN     "rejectedAt" TIMESTAMP(3),
ADD COLUMN     "requestedCode" TEXT,
ADD COLUMN     "shift" TEXT,
ADD COLUMN     "viaAgencyId" TEXT;

-- CreateTable
CREATE TABLE "PackagePlan" (
    "type" "AccountType" NOT NULL,
    "name" TEXT NOT NULL,
    "monthlyPrice" DECIMAL(12,2) NOT NULL,
    "yearlyPrice" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "maxDoctors" INTEGER,
    "maxReceptionists" INTEGER,
    "maxBillers" INTEGER,
    "maxPatientsPerMonth" INTEGER,
    "maxConnections" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PackagePlan_pkey" PRIMARY KEY ("type")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "organizationId" TEXT NOT NULL,
    "cycle" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "Department" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberId" (
    "code" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "claimedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberId_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "MemberIdAlias" (
    "code" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberIdAlias_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "EnrollmentCode" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnrollmentCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgencyConnection" (
    "id" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgencyConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SignInCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignInCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatRoom" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "conversationId" TEXT,
    "pairKey" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMember" (
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "ChatMember_pkey" PRIMARY KEY ("roomId","userId")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatBlock" (
    "organizationId" TEXT NOT NULL,
    "pairKey" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatBlock_pkey" PRIMARY KEY ("organizationId","pairKey")
);

-- CreateIndex
CREATE UNIQUE INDEX "Department_organizationId_name_key" ON "Department"("organizationId", "name");

-- CreateIndex
CREATE INDEX "MemberId_organizationId_role_status_idx" ON "MemberId"("organizationId", "role", "status");

-- CreateIndex
CREATE INDEX "MemberIdAlias_userId_idx" ON "MemberIdAlias"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EnrollmentCode_tokenHash_key" ON "EnrollmentCode"("tokenHash");

-- CreateIndex
CREATE INDEX "EnrollmentCode_organizationId_patientId_idx" ON "EnrollmentCode"("organizationId", "patientId");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyConnection_agencyId_organizationId_key" ON "AgencyConnection"("agencyId", "organizationId");

-- CreateIndex
CREATE INDEX "SignInCode_userId_purpose_idx" ON "SignInCode"("userId", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "ChatRoom_appointmentId_key" ON "ChatRoom"("appointmentId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatRoom_conversationId_key" ON "ChatRoom"("conversationId");

-- CreateIndex
CREATE INDEX "ChatRoom_organizationId_lastMessageAt_idx" ON "ChatRoom"("organizationId", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChatRoom_id_organizationId_key" ON "ChatRoom"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatRoom_organizationId_pairKey_key" ON "ChatRoom"("organizationId", "pairKey");

-- CreateIndex
CREATE INDEX "ChatMember_userId_idx" ON "ChatMember"("userId");

-- CreateIndex
CREATE INDEX "ChatMessage_roomId_createdAt_idx" ON "ChatMessage"("roomId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_code_key" ON "Appointment"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_consultationSaleId_key" ON "Appointment"("consultationSaleId");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_joinCode_key" ON "Organization"("joinCode");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_hospitalEmail_key" ON "Organization"("hospitalEmail");

-- CreateIndex
CREATE INDEX "Patient_memberCode_idx" ON "Patient"("memberCode");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_organizationId_memberCode_key" ON "Patient"("organizationId", "memberCode");

-- CreateIndex
CREATE UNIQUE INDEX "User_loginEmail_key" ON "User"("loginEmail");

-- CreateIndex
CREATE UNIQUE INDEX "User_loginId_key" ON "User"("loginId");

-- CreateIndex
CREATE INDEX "User_memberCode_idx" ON "User"("memberCode");

-- CreateIndex
CREATE INDEX "User_requestedCode_idx" ON "User"("requestedCode");

-- CreateIndex
CREATE UNIQUE INDEX "User_primaryUserId_organizationId_key" ON "User"("primaryUserId", "organizationId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_primaryUserId_fkey" FOREIGN KEY ("primaryUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Provider" ADD CONSTRAINT "Provider_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberId" ADD CONSTRAINT "MemberId_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnrollmentCode" ADD CONSTRAINT "EnrollmentCode_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnrollmentCode" ADD CONSTRAINT "EnrollmentCode_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnrollmentCode" ADD CONSTRAINT "EnrollmentCode_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyConnection" ADD CONSTRAINT "AgencyConnection_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyConnection" ADD CONSTRAINT "AgencyConnection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignInCode" ADD CONSTRAINT "SignInCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatRoom" ADD CONSTRAINT "ChatRoom_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatRoom" ADD CONSTRAINT "ChatRoom_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMember" ADD CONSTRAINT "ChatMember_roomId_organizationId_fkey" FOREIGN KEY ("roomId", "organizationId") REFERENCES "ChatRoom"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMember" ADD CONSTRAINT "ChatMember_userId_organizationId_fkey" FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_roomId_organizationId_fkey" FOREIGN KEY ("roomId", "organizationId") REFERENCES "ChatRoom"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_senderId_organizationId_fkey" FOREIGN KEY ("senderId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatBlock" ADD CONSTRAINT "ChatBlock_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Rules the database enforces, whichever screen, import or script adds a record:
-- IDs, hospital codes, appointment IDs, package limits and chat room links.
-- The API turns errors that start with MEDSYNC_LIMIT into "Upgrade Package" messages.
-- ---------------------------------------------------------------------------

-- Starting prices and limits. The Super Admin can change them.
INSERT INTO "PackagePlan" ("type", "name", "monthlyPrice", "yearlyPrice", "currency", "maxDoctors", "maxReceptionists", "maxBillers", "maxPatientsPerMonth", "maxConnections", "updatedAt") VALUES
  ('SOLO_DOCTOR', 'Solo Doctor', 49, 490, 'USD', 1, 1, 0, 100, 0, CURRENT_TIMESTAMP),
  ('HOSPITAL', 'Hospital / Clinic', 299, 2990, 'USD', 20, 5, 3, 5000, 0, CURRENT_TIMESTAMP),
  ('BILLING_AGENCY', 'Billing Agency', 149, 1490, 'USD', 0, 0, 5, 0, 10, CURRENT_TIMESTAMP);

-- A chat room belongs to one appointment, or is one role-to-role conversation. Never both.
ALTER TABLE "ChatRoom" ADD CONSTRAINT "ChatRoom_one_link" CHECK (
  ("appointmentId" IS NOT NULL AND "conversationId" IS NULL AND "pairKey" IS NULL)
  OR ("appointmentId" IS NULL AND "conversationId" IS NOT NULL AND "pairKey" IS NOT NULL)
);

CREATE SEQUENCE medsync_patient_id START 1001;
CREATE SEQUENCE medsync_doctor_id START 2001;
CREATE SEQUENCE medsync_receptionist_id START 3001;
CREATE SEQUENCE medsync_biller_id START 4001;
-- ADM-0001 is kept for the Super Admin.
CREATE SEQUENCE medsync_admin_id START 2;
CREATE SEQUENCE medsync_conversation_id START 1;

CREATE FUNCTION medsync_next_id(person_role text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  next_code text;
BEGIN
  LOOP
    next_code := CASE person_role
      WHEN 'PATIENT' THEN 'PAT-' || nextval('medsync_patient_id')
      WHEN 'DOCTOR' THEN 'DOC-' || nextval('medsync_doctor_id')
      WHEN 'RECEPTIONIST' THEN 'REC-' || nextval('medsync_receptionist_id')
      WHEN 'BILLING_SPECIALIST' THEN 'BILL-' || nextval('medsync_biller_id')
      WHEN 'ADMIN' THEN 'ADM-' || to_char(nextval('medsync_admin_id'), 'FM99990000')
    END;
    IF next_code IS NULL THEN
      RAISE EXCEPTION 'No ID format for role %', person_role;
    END IF;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM "User" WHERE "memberCode" = next_code)
      AND NOT EXISTS (SELECT 1 FROM "Patient" WHERE "memberCode" = next_code)
      AND NOT EXISTS (SELECT 1 FROM "MemberId" WHERE "code" = next_code)
      AND NOT EXISTS (SELECT 1 FROM "MemberIdAlias" WHERE "code" = next_code);
  END LOOP;
  RETURN next_code;
END $$;

-- "Dr. Ali Khan" -> ALI-KHAN. Blank when the name has no A-Z letters, such as one in Urdu.
CREATE FUNCTION medsync_slug(value text, max_length integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT trim(BOTH '-' FROM left(trim(BOTH '-' FROM regexp_replace(upper(coalesce(value, '')), '[^A-Z0-9]+', '-', 'g')), max_length))
$$;

CREATE FUNCTION medsync_join_code(org_name text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  base text := medsync_slug(split_part(trim(org_name), ' ', 1), 12);
  candidate text;
  attempt integer := 0;
BEGIN
  base := replace(base, '-', '');
  IF base = '' THEN base := 'CLINIC'; END IF;
  LOOP
    attempt := attempt + 1;
    -- Three digits first, then six if that name is popular.
    candidate := base || '-' || CASE WHEN attempt <= 50 THEN floor(100 + random() * 900)::int ELSE floor(100000 + random() * 900000)::int END;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM "Organization" WHERE "joinCode" = candidate);
  END LOOP;
  RETURN candidate;
END $$;

CREATE FUNCTION medsync_organization_defaults() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."joinCode" IS NULL THEN
    NEW."joinCode" := medsync_join_code(NEW."name");
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER medsync_organization_defaults BEFORE INSERT ON "Organization"
  FOR EACH ROW EXECUTE FUNCTION medsync_organization_defaults();

-- Locks the account so two people added at the same moment can't both take the last place.
CREATE FUNCTION medsync_lock_account(org_id text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  account_type text;
BEGIN
  SELECT "accountType"::text INTO account_type FROM "Organization" WHERE "id" = org_id FOR NO KEY UPDATE;
  IF EXISTS (SELECT 1 FROM "Subscription" WHERE "organizationId" = org_id AND "expiresAt" < (now() AT TIME ZONE 'UTC')) THEN
    RAISE EXCEPTION 'MEDSYNC_LIMIT:EXPIRED';
  END IF;
  RETURN account_type;
END $$;

CREATE FUNCTION medsync_user_rules() RETURNS trigger LANGUAGE plpgsql AS $$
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
    SELECT CASE NEW."role"::text WHEN 'DOCTOR' THEN "maxDoctors" WHEN 'RECEPTIONIST' THEN "maxReceptionists" ELSE "maxBillers" END
      INTO allowed FROM "PackagePlan" WHERE "type"::text = account_type;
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
END $$;
CREATE TRIGGER medsync_user_rules BEFORE INSERT OR UPDATE ON "User"
  FOR EACH ROW EXECUTE FUNCTION medsync_user_rules();

CREATE FUNCTION medsync_patient_rules() RETURNS trigger LANGUAGE plpgsql AS $$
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
    SELECT "maxPatientsPerMonth" INTO allowed FROM "PackagePlan" WHERE "type"::text = account_type;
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
END $$;
CREATE TRIGGER medsync_patient_rules BEFORE INSERT OR UPDATE OF "userId", "memberCode", "mergedIntoId" ON "Patient"
  FOR EACH ROW EXECUTE FUNCTION medsync_patient_rules();

-- APT-SHIFA-DR-ALI-PAT-AHMED-20261202-001: hospital, doctor, patient's first name and the local date.
CREATE FUNCTION medsync_appointment_code(org_id text, provider_id text, patient_id text, starts timestamp) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  hospital text;
  zone text;
  doctor text;
  patient text;
  base text;
  candidate text;
  counter integer := 0;
BEGIN
  SELECT split_part("joinCode", '-', 1), "timezone" INTO hospital, zone FROM "Organization" WHERE "id" = org_id;
  SELECT medsync_slug(regexp_replace("fullName", '^\s*dr\.?\s+', '', 'i'), 24) INTO doctor FROM "Provider" WHERE "id" = provider_id;
  SELECT coalesce(nullif(medsync_slug("firstName", 16), ''), split_part("memberCode", '-', 2)) INTO patient FROM "Patient" WHERE "id" = patient_id;
  base := 'APT-' || coalesce(hospital, 'CLINIC') || '-DR-' || coalesce(nullif(doctor, ''), 'DOCTOR')
    || '-PAT-' || coalesce(nullif(patient, ''), 'PATIENT')
    || '-' || to_char((starts AT TIME ZONE 'UTC') AT TIME ZONE coalesce(zone, 'UTC'), 'YYYYMMDD');
  PERFORM pg_advisory_xact_lock(hashtext(base));
  LOOP
    counter := counter + 1;
    candidate := base || '-' || lpad(counter::text, greatest(3, length(counter::text)), '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM "Appointment" WHERE "code" = candidate);
  END LOOP;
  RETURN candidate;
END $$;

CREATE FUNCTION medsync_appointment_defaults() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."code" IS NULL THEN
    NEW."code" := medsync_appointment_code(NEW."organizationId", NEW."providerId", NEW."patientId", NEW."startsAt");
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER medsync_appointment_defaults BEFORE INSERT ON "Appointment"
  FOR EACH ROW EXECUTE FUNCTION medsync_appointment_defaults();

CREATE FUNCTION medsync_chat_room_defaults() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."appointmentId" IS NULL AND NEW."conversationId" IS NULL THEN
    NEW."conversationId" := 'CONV-' || to_char(nextval('medsync_conversation_id'), 'FM9999000000');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER medsync_chat_room_defaults BEFORE INSERT ON "ChatRoom"
  FOR EACH ROW EXECUTE FUNCTION medsync_chat_room_defaults();

-- ---------------------------------------------------------------------------
-- Existing records. Current accounts start on the Hospital package for one year.
-- Nobody is removed if an account is already over a limit; it just can't add more.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  item record;
BEGIN
  FOR item IN SELECT "id", "name" FROM "Organization" WHERE "joinCode" IS NULL ORDER BY "createdAt" LOOP
    UPDATE "Organization" SET "joinCode" = medsync_join_code(item."name") WHERE "id" = item."id";
  END LOOP;
  INSERT INTO "Subscription" ("organizationId", "cycle", "price", "currency", "startsAt", "expiresAt", "updatedAt")
    SELECT o."id", 'YEARLY', p."yearlyPrice", p."currency", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + interval '1 year', CURRENT_TIMESTAMP
    FROM "Organization" o JOIN "PackagePlan" p ON p."type" = o."accountType";

  -- Fills sign-in emails for everyone, and IDs for active staff.
  FOR item IN SELECT "id" FROM "User" ORDER BY "createdAt", "id" LOOP
    UPDATE "User" SET "email" = "email" WHERE "id" = item."id";
  END LOOP;
  -- Inactive staff keep an ID too, so it shows on their profile.
  FOR item IN SELECT "id", "role"::text AS person_role FROM "User" WHERE "memberCode" IS NULL AND "role" <> 'PATIENT' AND "status" <> 'PENDING_APPROVAL' ORDER BY "createdAt", "id" LOOP
    UPDATE "User" SET "memberCode" = medsync_next_id(item.person_role) WHERE "id" = item."id";
  END LOOP;
  -- Gives each chart its ID, and the same ID to its portal account.
  FOR item IN SELECT "id" FROM "Patient" WHERE "mergedIntoId" IS NULL ORDER BY "createdAt", "id" LOOP
    UPDATE "Patient" SET "memberCode" = NULL WHERE "id" = item."id";
  END LOOP;
  FOR item IN SELECT "id", "organizationId", "providerId", "patientId", "startsAt" FROM "Appointment" WHERE "code" IS NULL ORDER BY "createdAt", "id" LOOP
    UPDATE "Appointment" SET "code" = medsync_appointment_code(item."organizationId", item."providerId", item."patientId", item."startsAt") WHERE "id" = item."id";
  END LOOP;
END $$;
