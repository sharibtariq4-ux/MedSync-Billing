-- Stage 14: plan limits and one administrator per account.
-- No data is deleted. Accounts that already have more than one administrator keep them; only new
-- administrators (or ones turned back on) are refused while another is active or waiting.

-- Small Practice: the numbers can be changed later on the Super Admin's Packages tab.
INSERT INTO "PackagePlan" ("type", "name", "monthlyPrice", "yearlyPrice", "currency", "maxDoctors", "maxReceptionists", "maxBillers", "maxPatientsPerMonth", "maxConnections", "updatedAt")
VALUES ('SMALL_PRACTICE', 'Small Practice', 129, 1290, 'USD', 5, 2, 1, 1000, 0, CURRENT_TIMESTAMP)
ON CONFLICT ("type") DO NOTHING;

-- Solo Doctor: the doctor runs the account alone, so no receptionists. People already active keep working.
UPDATE "PackagePlan" SET "maxReceptionists" = 0, "updatedAt" = CURRENT_TIMESTAMP WHERE "type" = 'SOLO_DOCTOR';

-- The Super Admin can delete an account. Its records are kept; nobody can sign in to it.
ALTER TABLE "Organization" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- One administrator per account. The Super Admin's own profiles in each account don't count.
CREATE FUNCTION medsync_one_admin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  others integer;
BEGIN
  IF NEW."role" <> 'ADMIN' OR NEW."status" NOT IN ('ACTIVE', 'PENDING_APPROVAL') OR NEW."deletedAt" IS NOT NULL OR NEW."isSuperAdmin" THEN
    RETURN NEW;
  END IF;
  IF NEW."primaryUserId" IS NOT NULL AND EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."primaryUserId" AND "isSuperAdmin") THEN
    RETURN NEW;
  END IF;
  -- Already an administrator here: an ordinary update, such as a sign-in time.
  IF TG_OP = 'UPDATE' THEN
    IF OLD."role" = 'ADMIN' AND OLD."status" IN ('ACTIVE', 'PENDING_APPROVAL') AND OLD."deletedAt" IS NULL AND OLD."organizationId" = NEW."organizationId" THEN
      RETURN NEW;
    END IF;
  END IF;
  PERFORM medsync_lock_account(NEW."organizationId");
  SELECT count(*) INTO others FROM "User" u
    WHERE u."organizationId" = NEW."organizationId" AND u."role" = 'ADMIN' AND u."id" <> NEW."id"
      AND u."status" IN ('ACTIVE', 'PENDING_APPROVAL') AND u."deletedAt" IS NULL AND NOT u."isSuperAdmin"
      AND NOT EXISTS (SELECT 1 FROM "User" m WHERE m."id" = u."primaryUserId" AND m."isSuperAdmin");
  IF others > 0 THEN
    RAISE EXCEPTION 'MEDSYNC_LIMIT:ADMIN';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER medsync_one_admin BEFORE INSERT OR UPDATE ON "User"
  FOR EACH ROW EXECUTE FUNCTION medsync_one_admin();
