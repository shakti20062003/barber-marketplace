-- AlterTable
ALTER TABLE "staff" ADD COLUMN     "consentAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "verificationPhotoUrl" TEXT,
ADD COLUMN     "verified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- Backfill: every pre-existing staff row was already bookable before this
-- column existed, so grandfather them in as verified rather than silently
-- making the whole live site's staff unbookable the moment this deploys.
-- Only staff created after this migration start out unverified.
UPDATE "staff" SET "verified" = true, "verifiedAt" = now() WHERE "verified" = false;
