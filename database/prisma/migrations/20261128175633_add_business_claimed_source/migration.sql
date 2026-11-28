-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "claimed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'SELF';

-- CreateIndex
CREATE UNIQUE INDEX "businesses_externalId_key" ON "businesses"("externalId");
