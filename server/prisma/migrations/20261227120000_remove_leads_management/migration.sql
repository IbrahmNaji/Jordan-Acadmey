-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_sourceId_fkey";

-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_assignedToId_fkey";

-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_customerId_fkey";

-- DropForeignKey
ALTER TABLE "Enrollment" DROP CONSTRAINT "Enrollment_leadId_fkey";

-- DropForeignKey
ALTER TABLE "Activity" DROP CONSTRAINT "Activity_leadId_fkey";

-- DropForeignKey
ALTER TABLE "Activity" DROP CONSTRAINT "Activity_userId_fkey";

-- DropForeignKey
ALTER TABLE "VehicleInquiry" DROP CONSTRAINT "VehicleInquiry_leadId_fkey";

-- DropForeignKey
ALTER TABLE "ConsentRecord" DROP CONSTRAINT "ConsentRecord_leadId_fkey";

-- DropIndex
DROP INDEX "Enrollment_leadId_key";

-- DropIndex
DROP INDEX "VehicleInquiry_leadId_key";

-- DropIndex
DROP INDEX "ConsentRecord_leadId_idx";

-- Add replacement customer links as nullable, then backfill before dropping legacy relations.
ALTER TABLE "Enrollment" ADD COLUMN "assignedToId" TEXT, ADD COLUMN "customerId" TEXT;
ALTER TABLE "VehicleInquiry" ADD COLUMN "customerId" TEXT;

-- Preserve contact data for leads referenced by existing enrollments, inquiries, or consents.
-- Existing linked customers are reused; otherwise one customer record is created per legacy lead.
INSERT INTO "Customer" ("id", "fullName", "phone", "email", "city", "notes", "createdAt", "updatedAt")
SELECT 'legacy-lead-' || l."id", l."fullName", l."phone", l."email", l."city", l."notes", l."createdAt", l."updatedAt"
FROM "Lead" l
WHERE l."customerId" IS NULL
  AND (EXISTS (SELECT 1 FROM "Enrollment" e WHERE e."leadId" = l."id")
    OR EXISTS (SELECT 1 FROM "VehicleInquiry" vi WHERE vi."leadId" = l."id")
    OR EXISTS (SELECT 1 FROM "ConsentRecord" cr WHERE cr."leadId" = l."id"))
ON CONFLICT ("id") DO NOTHING;

UPDATE "Enrollment" e
SET "customerId" = COALESCE(l."customerId", 'legacy-lead-' || l."id"),
    "assignedToId" = l."assignedToId"
FROM "Lead" l WHERE e."leadId" = l."id";
UPDATE "VehicleInquiry" vi
SET "customerId" = COALESCE(l."customerId", 'legacy-lead-' || l."id")
FROM "Lead" l WHERE vi."leadId" = l."id";
UPDATE "ConsentRecord" cr
SET "customerId" = COALESCE(cr."customerId", l."customerId", 'legacy-lead-' || l."id")
FROM "Lead" l WHERE cr."leadId" = l."id";

ALTER TABLE "Enrollment" ALTER COLUMN "customerId" SET NOT NULL;
ALTER TABLE "VehicleInquiry" ALTER COLUMN "customerId" SET NOT NULL;
ALTER TABLE "Enrollment" DROP COLUMN "leadId";
ALTER TABLE "VehicleInquiry" DROP COLUMN "leadId";
ALTER TABLE "ConsentRecord" DROP COLUMN "leadId";

-- DropTable
DROP TABLE "CampaignSource";

-- DropTable
DROP TABLE "Lead";

-- DropTable
DROP TABLE "Activity";

-- DropEnum
DROP TYPE "Channel";

-- DropEnum
DROP TYPE "LeadStatus";

-- DropEnum
DROP TYPE "ActivityType";

-- CreateIndex
CREATE INDEX "Enrollment_customerId_idx" ON "Enrollment"("customerId");

-- CreateIndex
CREATE INDEX "Enrollment_assignedToId_idx" ON "Enrollment"("assignedToId");

-- CreateIndex
CREATE INDEX "VehicleInquiry_customerId_idx" ON "VehicleInquiry"("customerId");

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleInquiry" ADD CONSTRAINT "VehicleInquiry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Redirect existing notification links away from removed administration routes.
UPDATE "Notification" SET "link" = '/admin' WHERE "link" LIKE '/admin/leads%';
